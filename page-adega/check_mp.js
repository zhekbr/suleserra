const fs = require('fs');
const vars = fs.readFileSync('.dev.vars', 'utf-8');
const mpToken = vars.match(/MP_ACCESS_TOKEN="?([^"\n]+)"?/)[1].trim();

fetch('https://api.mercadopago.com/v1/payments/166685680627', {
  headers: { 'Authorization': 'Bearer ' + mpToken }
})
.then(async r => {
  console.log('MP Status:', r.status);
  const data = await r.json();
  console.log('Payment Status:', data.status);
})
.catch(console.error);
