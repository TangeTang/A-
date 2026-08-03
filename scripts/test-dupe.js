const http = require('http');
const BASE = 'http://localhost:5175';

function request(method, path, headers, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE);
    const opts = {
      hostname: url.hostname, port: url.port, path: url.pathname,
      method, headers: { 'Content-Type': 'application/json', ...headers }
    };
    const req = http.request(opts, (res) => {
      let data = '';
      res.on('data', chunk => (data += chunk));
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function main() {
  const admin = { 'x-admin-api-key': 'change-me' };

  // Create product
  const prod = await request('POST', '/admin/products', admin, {
    name: '测试', code: 'DUPETEST_' + Date.now(), defaultDeviceLimit: 1, defaultValidDays: 30
  });
  console.log('商品:', prod.status, prod.body.code);

  // Create cards
  const cards = await request('POST', '/admin/cards', admin, { productId: prod.body.id, quantity: 1 });
  const cardCode = cards.body[0].cardCode;
  console.log('卡密:', cardCode);

  // First activation
  const act1 = await request('POST', '/api/auth/activate', {}, {
    cardCode, deviceId: 'DEV-DUPE', deviceName: 'Test'
  });
  console.log('第1次激活:', act1.status, act1.body.token ? 'OK' : act1.body);

  // Second activation (same device)
  const act2 = await request('POST', '/api/auth/activate', {}, {
    cardCode, deviceId: 'DEV-DUPE', deviceName: 'Test'
  });
  console.log('第2次激活:', act2.status, act2.body);
}

main().catch(err => console.error('Fatal:', err));
