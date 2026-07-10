const fs = require('fs');
const vars = fs.readFileSync('.dev.vars', 'utf-8');
const supabaseUrl = vars.match(/SUPABASE_URL="(.+)"/)[1].trim();
const supabaseKey = vars.match(/SUPABASE_SERVICE_KEY="(.+)"/)[1].trim();

fetch(supabaseUrl + '/rest/v1/orders?payment_id=eq.166685680627', {
  method: 'PATCH',
  headers: {
    'apikey': supabaseKey,
    'Authorization': 'Bearer ' + supabaseKey,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({ status: 'paid' })
})
.then(async r => {
  console.log('Status:', r.status);
  console.log('Body:', await r.text());
})
.catch(console.error);
