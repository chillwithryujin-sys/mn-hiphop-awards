const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'bhiismaYRM2026';
const DATA_DIR = path.join(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// Active SSE clients & admin session tokens
const sseClients = new Set();
const adminTokens = new Set();

function createId(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

function getDefaultData() {
  return {
    eventTitle: 'BEST OF THE YEAR',
    eventSubtitle: 'Mongolian HipHop Awards — Live Stream Voting',
    votingOpen: true,
    categories: [
      {
        id: 'cat_artist',
        title: 'Оны шилдэг артист (Artist of the Year)',
        description: '2026 оны Монгол Хип Хоп урлагт хамгийн их нөлөө үзүүлсэн артист',
        nominees: [
          { id: 'nom_1', name: 'Vandebo', subtitle: 'Independent', votes: 0, addedByViewer: false },
          { id: 'nom_2', name: 'Ginjin', subtitle: 'Single & Live', votes: 0, addedByViewer: false },
          { id: 'nom_3', name: 'Mrs M', subtitle: 'Solo Era', votes: 0, addedByViewer: false },
          { id: 'nom_4', name: 'Desant', subtitle: 'Classic Flow', votes: 0, addedByViewer: false },
        ],
      },
      {
        id: 'cat_song',
        title: 'Оны шилдэг дуу (Song of the Year)',
        description: 'Хамгийн олон сонсогчид хүрсэн, хит болсон дуу',
        nominees: [
          { id: 'nom_5', name: 'Vandebo — Boroo', subtitle: 'Single', votes: 0, addedByViewer: false },
          { id: 'nom_6', name: 'ThunderZ — Ulaanbaatar', subtitle: 'Single', votes: 0, addedByViewer: false },
          { id: 'nom_7', name: 'Ginjin & Mrs M — Midnight', subtitle: 'Collab', votes: 0, addedByViewer: false },
        ],
      },
      {
        id: 'cat_rookie',
        title: 'Оны шилдэг шинэ артист (Rookie of the Year)',
        description: 'Шинээр гарч ирж буй хүчирхэг залуу уран бүтээлч',
        nominees: [
          { id: 'nom_8', name: 'Young Mo’G', subtitle: 'New Wave', votes: 0, addedByViewer: false },
          { id: 'nom_9', name: '168', subtitle: 'Trap / Drill', votes: 0, addedByViewer: false },
        ],
      },
      {
        id: 'cat_album',
        title: 'Оны шилдэг цомог (Album of the Year)',
        description: 'Бүрэн хэмжээний шилдэг цомог эсвэл EP',
        nominees: [
          { id: 'nom_10', name: 'Night in UB', subtitle: 'LP', votes: 0, addedByViewer: false },
          { id: 'nom_11', name: 'Nomad Flow', subtitle: 'EP', votes: 0, addedByViewer: false },
        ],
      },
    ],
    // Map of voterId -> { [categoryId]: nomineeId }
    voterChoices: {},
  };
}

function loadStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_PATH)) {
    const initial = getDefaultData();
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed.categories || !Array.isArray(parsed.categories)) {
      throw new Error('Invalid store format');
    }
    if (!parsed.voterChoices) parsed.voterChoices = {};
    return parsed;
  } catch {
    const fallback = getDefaultData();
    fs.writeFileSync(STORE_PATH, JSON.stringify(fallback, null, 2), 'utf8');
    return fallback;
  }
}

let store = loadStore();

function saveStore() {
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function getPublicState(voterId = null) {
  const totalVotes = store.categories.reduce(
    (sum, cat) => sum + cat.nominees.reduce((s, n) => s + (n.votes || 0), 0),
    0
  );
  return {
    eventTitle: store.eventTitle,
    eventSubtitle: store.eventSubtitle,
    votingOpen: store.votingOpen,
    totalVotes,
    activeViewers: sseClients.size,
    categories: store.categories.map((cat) => {
      const catTotal = cat.nominees.reduce((s, n) => s + (n.votes || 0), 0);
      return {
        id: cat.id,
        title: cat.title,
        description: cat.description || '',
        totalVotes: catTotal,
        nominees: [...cat.nominees]
          .sort((a, b) => (b.votes || 0) - (a.votes || 0))
          .map((n) => ({
            id: n.id,
            name: n.name,
            subtitle: n.subtitle || '',
            votes: n.votes || 0,
            addedByViewer: Boolean(n.addedByViewer),
          })),
      };
    }),
    myVotes: voterId && store.voterChoices[voterId] ? store.voterChoices[voterId] : {},
  };
}

function broadcastState(eventType = 'state') {
  const payload = JSON.stringify(getPublicState());
  const msg = `event: ${eventType}\ndata: ${payload}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(msg);
    } catch {
      sseClients.delete(res);
    }
  }
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1024 * 64) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function isAdmin(req) {
  const authHeader = req.headers['authorization'] || '';
  if (!authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  return adminTokens.has(token);
}

function sanitizeText(value, maxLen = 80) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function castVoteForVoter(voterId, category, nomineeId) {
  if (!store.voterChoices[voterId]) {
    store.voterChoices[voterId] = {};
  }
  const previousNomineeId = store.voterChoices[voterId][category.id];
  if (previousNomineeId === nomineeId) {
    return { changed: false, message: 'Та энэ нэр дэвшигчид саналаа өгсөн байна.' };
  }

  if (previousNomineeId) {
    const prevNominee = category.nominees.find((n) => n.id === previousNomineeId);
    if (prevNominee && prevNominee.votes > 0) {
      prevNominee.votes -= 1;
    }
  }

  const targetNominee = category.nominees.find((n) => n.id === nomineeId);
  if (!targetNominee) {
    return { error: 'Нэр дэвшигч олдсонгүй.' };
  }

  targetNominee.votes = (targetNominee.votes || 0) + 1;
  store.voterChoices[voterId][category.id] = nomineeId;
  return { changed: true, nominee: targetNominee };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  // --- SSE Real-time Stream ---
  if (req.method === 'GET' && pathname === '/api/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    sseClients.add(res);
    res.write(`event: state\ndata: ${JSON.stringify(getPublicState())}\n\n`);
    broadcastState('viewers');

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25000);

    const cleanup = () => {
      clearInterval(heartbeat);
      if (sseClients.delete(res)) {
        broadcastState('viewers');
      }
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
    return;
  }

  // --- Public State ---
  if (req.method === 'GET' && pathname === '/api/state') {
    const voterId = url.searchParams.get('voterId') || null;
    return sendJson(res, 200, getPublicState(voterId));
  }

  // --- Cast Vote ---
  if (req.method === 'POST' && pathname === '/api/vote') {
    try {
      if (!store.votingOpen) {
        return sendJson(res, 403, { error: 'Санал хураалт түр хаагдсан байна.' });
      }
      const body = await parseBody(req);
      const categoryId = sanitizeText(body.categoryId, 60);
      const nomineeId = sanitizeText(body.nomineeId, 60);
      const voterId = sanitizeText(body.voterId, 80);

      if (!categoryId || !nomineeId || !voterId) {
        return sendJson(res, 400, { error: 'Мэдээлэл дутуу байна.' });
      }

      const category = store.categories.find((c) => c.id === categoryId);
      if (!category) {
        return sendJson(res, 404, { error: 'Номинаци олдсонгүй.' });
      }

      const result = castVoteForVoter(voterId, category, nomineeId);
      if (result.error) {
        return sendJson(res, 404, { error: result.error });
      }

      saveStore();
      broadcastState('state');
      return sendJson(res, 200, {
        ok: true,
        changed: result.changed,
        state: getPublicState(voterId),
      });
    } catch (err) {
      return sendJson(res, 400, { error: err.message || 'Алдаа гарлаа.' });
    }
  }

  // --- Viewer "Others" Live Nominee Addition ---
  if (req.method === 'POST' && pathname === '/api/nominees/other') {
    try {
      if (!store.votingOpen) {
        return sendJson(res, 403, { error: 'Санал хураалт түр хаагдсан байна.' });
      }
      const body = await parseBody(req);
      const categoryId = sanitizeText(body.categoryId, 60);
      const name = sanitizeText(body.name, 60);
      const subtitle = sanitizeText(body.subtitle || '', 50);
      const voterId = sanitizeText(body.voterId, 80);

      if (!categoryId || !name || !voterId) {
        return sendJson(res, 400, { error: 'Артистын нэр болон ангиллыг бөглөнө үү.' });
      }
      if (name.length < 2) {
        return sendJson(res, 400, { error: 'Нэр хамгийн багадаа 2 тэмдэгт байх ёстой.' });
      }

      const category = store.categories.find((c) => c.id === categoryId);
      if (!category) {
        return sendJson(res, 404, { error: 'Номинаци олдсонгүй.' });
      }

      // Check if nominee already exists (case-insensitive)
      const existing = category.nominees.find(
        (n) => n.name.toLowerCase() === name.toLowerCase()
      );

      let targetNominee = existing;
      let created = false;
      if (!targetNominee) {
        targetNominee = {
          id: createId('nom'),
          name,
          subtitle: subtitle || 'Үзэгч нэмсэн (Others)',
          votes: 0,
          addedByViewer: true,
        };
        category.nominees.push(targetNominee);
        created = true;
      }

      // Automatically cast vote for this nominee so the viewer's vote counts immediately
      castVoteForVoter(voterId, category, targetNominee.id);

      saveStore();
      broadcastState('state');
      return sendJson(res, 200, {
        ok: true,
        created,
        nominee: targetNominee,
        state: getPublicState(voterId),
      });
    } catch (err) {
      return sendJson(res, 400, { error: err.message || 'Алдаа гарлаа.' });
    }
  }

  // --- Admin Login ---
  if (req.method === 'POST' && pathname === '/api/admin/login') {
    try {
      const body = await parseBody(req);
      const password = typeof body.password === 'string' ? body.password : '';
      if (password !== ADMIN_PASSWORD) {
        return sendJson(res, 401, { error: 'Нууц үг буруу байна!' });
      }
      const token = crypto.randomBytes(24).toString('hex');
      adminTokens.add(token);
      return sendJson(res, 200, { ok: true, token });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // --- Admin Verify ---
  if (req.method === 'GET' && pathname === '/api/admin/me') {
    return sendJson(res, 200, { isAdmin: isAdmin(req) });
  }

  // --- Admin Logout ---
  if (req.method === 'POST' && pathname === '/api/admin/logout') {
    const authHeader = req.headers['authorization'] || '';
    if (authHeader.startsWith('Bearer ')) {
      adminTokens.delete(authHeader.slice(7).trim());
    }
    return sendJson(res, 200, { ok: true });
  }

  // --- Admin: Add Nomination Category ---
  if (req.method === 'POST' && pathname === '/api/admin/categories') {
    if (!isAdmin(req)) return sendJson(res, 401, { error: 'Admin эрх шаардлагатай.' });
    try {
      const body = await parseBody(req);
      const title = sanitizeText(body.title, 90);
      const description = sanitizeText(body.description || '', 140);
      if (!title) return sendJson(res, 400, { error: 'Номинацийн нэр оруулна уу.' });

      const newCat = {
        id: createId('cat'),
        title,
        description,
        nominees: [],
      };
      store.categories.push(newCat);
      saveStore();
      broadcastState('state');
      return sendJson(res, 200, { ok: true, category: newCat, state: getPublicState() });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // --- Admin: Delete Nomination Category ---
  if (req.method === 'DELETE' && pathname.startsWith('/api/admin/categories/')) {
    if (!isAdmin(req)) return sendJson(res, 401, { error: 'Admin эрх шаардлагатай.' });
    const categoryId = decodeURIComponent(pathname.replace('/api/admin/categories/', ''));
    const idx = store.categories.findIndex((c) => c.id === categoryId);
    if (idx === -1) return sendJson(res, 404, { error: 'Номинаци олдсонгүй.' });

    store.categories.splice(idx, 1);
    for (const vId of Object.keys(store.voterChoices)) {
      delete store.voterChoices[vId][categoryId];
    }
    saveStore();
    broadcastState('state');
    return sendJson(res, 200, { ok: true, state: getPublicState() });
  }

  // --- Admin: Add Official Nominee ---
  if (req.method === 'POST' && pathname === '/api/admin/nominees') {
    if (!isAdmin(req)) return sendJson(res, 401, { error: 'Admin эрх шаардлагатай.' });
    try {
      const body = await parseBody(req);
      const categoryId = sanitizeText(body.categoryId, 60);
      const name = sanitizeText(body.name, 60);
      const subtitle = sanitizeText(body.subtitle || '', 50);

      if (!categoryId || !name) {
        return sendJson(res, 400, { error: 'Ангилал болон нэр дэвшигчийн нэр оруулна уу.' });
      }
      const category = store.categories.find((c) => c.id === categoryId);
      if (!category) return sendJson(res, 404, { error: 'Номинаци олдсонгүй.' });

      const duplicate = category.nominees.find(
        (n) => n.name.toLowerCase() === name.toLowerCase()
      );
      if (duplicate) {
        return sendJson(res, 409, { error: 'Энэ нэр дэвшигч аль хэдийн бүртгэгдсэн байна.' });
      }

      const newNom = {
        id: createId('nom'),
        name,
        subtitle,
        votes: 0,
        addedByViewer: false,
      };
      category.nominees.push(newNom);
      saveStore();
      broadcastState('state');
      return sendJson(res, 200, { ok: true, nominee: newNom, state: getPublicState() });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // --- Admin: Delete Nominee ---
  if (req.method === 'DELETE' && pathname.startsWith('/api/admin/nominees/')) {
    if (!isAdmin(req)) return sendJson(res, 401, { error: 'Admin эрх шаардлагатай.' });
    const parts = pathname.replace('/api/admin/nominees/', '').split('/');
    if (parts.length !== 2) return sendJson(res, 400, { error: 'Буруу хаяг.' });
    const [categoryId, nomineeId] = parts.map(decodeURIComponent);

    const category = store.categories.find((c) => c.id === categoryId);
    if (!category) return sendJson(res, 404, { error: 'Номинаци олдсонгүй.' });

    const nomIdx = category.nominees.findIndex((n) => n.id === nomineeId);
    if (nomIdx === -1) return sendJson(res, 404, { error: 'Нэр дэвшигч олдсонгүй.' });

    category.nominees.splice(nomIdx, 1);
    for (const vId of Object.keys(store.voterChoices)) {
      if (store.voterChoices[vId][categoryId] === nomineeId) {
        delete store.voterChoices[vId][categoryId];
      }
    }
    saveStore();
    broadcastState('state');
    return sendJson(res, 200, { ok: true, state: getPublicState() });
  }

  // --- Admin: Toggle Voting Open/Closed ---
  if (req.method === 'POST' && pathname === '/api/admin/toggle-voting') {
    if (!isAdmin(req)) return sendJson(res, 401, { error: 'Admin эрх шаардлагатай.' });
    store.votingOpen = !store.votingOpen;
    saveStore();
    broadcastState('state');
    return sendJson(res, 200, { ok: true, votingOpen: store.votingOpen });
  }

  // --- Admin: Reset All Votes to 0 ---
  if (req.method === 'POST' && pathname === '/api/admin/reset-votes') {
    if (!isAdmin(req)) return sendJson(res, 401, { error: 'Admin эрх шаардлагатай.' });
    for (const cat of store.categories) {
      for (const nom of cat.nominees) {
        nom.votes = 0;
      }
    }
    store.voterChoices = {};
    saveStore();
    broadcastState('state');
    return sendJson(res, 200, { ok: true, state: getPublicState() });
  }

  // --- Static File Serving ---
  let filePath = pathname === '/' ? '/index.html' : pathname;
  const safePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    const ext = path.extname(fullPath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

server.listen(PORT, () => {
  console.log(`🎤 Mongolian HipHop Awards Live Voting running at http://localhost:${PORT}`);
  console.log(`🔐 Admin password: ${ADMIN_PASSWORD}`);
});
