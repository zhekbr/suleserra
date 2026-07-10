const fs = require('fs');
const vars = fs.readFileSync('.dev.vars', 'utf-8');
const supabaseUrl = vars.match(/SUPABASE_URL="(.+)"/)[1].trim();
const supabaseKey = vars.match(/SUPABASE_SERVICE_KEY="(.+)"/)[1].trim();

fetch(supabaseUrl + '/rest/v1/orders?select=id,status,payment_id,created_at&order=created_at.desc&limit=5', {
  headers: {
    'apikey': supabaseKey,
    'Authorization': 'Bearer ' + supabaseKey
  }
})
.then(async r => {
  console.log('Status:', r.status);
  console.log('Body:', await r.text());
})
.catch(e => console.error(e));
