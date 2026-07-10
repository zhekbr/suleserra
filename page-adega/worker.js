/**
 * Cloudflare Worker — Adega Suleserra
 * Processa pagamentos via MercadoPago API
 *
 * 
 * URL final: https://adega-payment.SEU_SUBDOMINIO.workers.dev
 */

// ——— CORS: Domínios autorizados a chamar este Worker ———
const ALLOWED_ORIGINS = [
  'file://',                          // para testar localmente (file://)
  'http://localhost',                 // localhost dev
  'https://adegasuleserra.com.br',    // !! Coloque seu domínio real aqui
  'https://www.adegasuleserra.com.br',
  'https://suleserra.com.br',
  'https://www.suleserra.com.br',
  'https://adega-store.pages.dev'
];

// Prefixo para a Idempotency-Key do MP (evita cobranças duplicadas)
function generateIdempotencyKey() {
  // Formato válido pelo MP: sem underscore seguido de letras/números complexos
  return 'adega' + Date.now() + Math.random().toString(36).slice(2, 9);
}

// ——— Handler principal ———
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';

    let allowedOrigin = ALLOWED_ORIGINS[2]; // Default: adegasuleserra.com.br
    if (origin === 'null' || origin.startsWith('http://localhost') || origin.startsWith('http://127.0.0.1') || origin.startsWith('file://') || ALLOWED_ORIGINS.includes(origin)) {
      allowedOrigin = origin === 'null' ? 'null' : origin;
    }

    // Headers CORS
    const corsHeaders = {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    };

    // Preflight CORS
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);

    // ——— Rota: POST /payment ———
    if (request.method === 'POST' && url.pathname === '/payment') {
      return handlePayment(request, env, corsHeaders);
    }

    // ——— Rota: GET /payment ———
    if (request.method === 'GET' && url.pathname === '/payment') {
      const paymentId = url.searchParams.get('id');
      if (!paymentId) return new Response(JSON.stringify({ error: 'Missing id' }), { status: 400, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      
      try {
        const checkRes = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
          headers: { 'Authorization': `Bearer ${env.MP_ACCESS_TOKEN}` },
        });
        const payment = await checkRes.json();
        return new Response(JSON.stringify({ status: payment.status }), { status: 200, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      } catch (err) {
        return new Response(JSON.stringify({ error: 'Error checking status' }), { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } });
      }
    }

    // ——— Rota: POST /webhook  (notificações do MP) ———
    if (request.method === 'POST' && url.pathname === '/webhook') {
      return handleWebhook(request, env);
    }

    // ——— Rota: GET /health ———
    if (request.method === 'GET' && url.pathname === '/health') {
      return new Response(JSON.stringify({ status: 'ok', ts: Date.now() }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
      });
    }

    return new Response('Not Found', { status: 404 });
  },
};

// ——— Processa pagamento ———
async function handlePayment(request, env, corsHeaders) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError('Payload inválido (JSON mal formado)', 400, corsHeaders);
  }

  // Validação mínima do payload
  const required = ['payment_method_id', 'transaction_amount', 'payer'];
  for (const field of required) {
    if (!body[field]) {
      return jsonError(`Campo obrigatório ausente: ${field}`, 400, corsHeaders);
    }
  }
  
  if (body.payment_method_id !== 'pix' && !body.token) {
    return jsonError(`Campo obrigatório ausente: token para cartão`, 400, corsHeaders);
  }

  const ACCESS_TOKEN = env.MP_ACCESS_TOKEN;
  if (!ACCESS_TOKEN) {
    console.error('MP_ACCESS_TOKEN não configurada!');
    return jsonError('Configuração do servidor incompleta', 500, corsHeaders);
  }

  // Monta o payload para a API do MP
  const paymentPayload = {
    transaction_amount: parseFloat(body.transaction_amount),
    description:        body.description || 'Compra na Adega Suleserra',
    payment_method_id:  body.payment_method_id,
    ...(body.token ? { token: body.token } : {}),
    ...(body.payment_method_id !== 'pix' ? { installments: body.installments ? parseInt(body.installments, 10) : 1 } : {}),
    ...(body.issuer_id ? { issuer_id: parseInt(body.issuer_id, 10) } : {}),
    payer: {
      email:          body.payer.email,
      first_name:     body.payer.first_name,
      last_name:      body.payer.last_name,
      identification: body.payer.identification,
      ...(body.payer.phone   ? { phone: body.payer.phone }   : {}),
      ...(body.payer.address ? { 
        address: {
          zip_code: body.payer.address.zip_code,
          street_name: body.payer.address.street_name,
          street_number: body.payer.address.street_number,
          neighborhood: body.payer.address.neighborhood
        } 
      } : {}),
    },
    additional_info: body.additional_info || {},
    notification_url: `https://${new URL(request.url).hostname}/webhook`
  };

  // Remove campos undefined (o MP rejeita campos nulos)
  const cleanPayload = JSON.parse(JSON.stringify(paymentPayload));

  console.log('[MP] Criando pagamento — amount:', cleanPayload.transaction_amount,
              '| method:', cleanPayload.payment_method_id,
              '| parcelas:', cleanPayload.installments);

  let mpResponse;
  try {
    mpResponse = await fetch('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: {
        'Content-Type':       'application/json',
        'Authorization':      `Bearer ${ACCESS_TOKEN}`,
        'X-Idempotency-Key':  generateIdempotencyKey(),
      },
      body: JSON.stringify(cleanPayload),
    });
  } catch (fetchErr) {
    console.error('[MP] Falha na chamada à API:', fetchErr);
    return jsonError('Erro ao conectar com MercadoPago', 502, corsHeaders);
  }

  const mpData = await mpResponse.json();

  if (!mpResponse.ok) {
    console.error('[MP] Erro detalhado da API:', JSON.stringify(mpData));
  } else {
    console.log('[MP] Resposta:', mpData.status, '|', mpData.status_detail,
                '| id:', mpData.id);
  }

  // ——— INTEGRAÇÃO DE AFILIADOS ———
  let affiliate_id = null;
  let commission_earned = 0;
  const SERVICE_KEY = env.SUPABASE_SERVICE_KEY;

  if (body.ref && SERVICE_KEY && env.SUPABASE_URL) {
    try {
      // Busca o afiliado pelo referral_code
      const affRes = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/affiliates?referral_code=eq.${body.ref}&select=id,commission_rate`, {
        headers: {
          'apikey': SERVICE_KEY,
          'Authorization': `Bearer ${SERVICE_KEY}`
        }
      });
      const affData = await affRes.json();
      if (affData && affData.length > 0) {
        affiliate_id = affData[0].id;
        commission_earned = parseFloat((cleanPayload.transaction_amount * parseFloat(affData[0].commission_rate)).toFixed(2));
        console.log(`[Afiliado] Venda atribuída ao afiliado ${body.ref}. Comissão: R$ ${commission_earned}`);
      }
    } catch (err) {
      console.error('[Afiliado] Erro ao buscar afiliado:', err);
    }
  }

  let engrave_photo_urls = [];
  if (body.engrave_photos_base64 && Array.isArray(body.engrave_photos_base64) && env.SUPABASE_SERVICE_KEY && env.SUPABASE_URL) {
    for (let base64str of body.engrave_photos_base64) {
      if (!base64str) continue;
      try {
        const byteCharacters = atob(base64str);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        
        const fileName = `engravings/${Date.now()}_${Math.random().toString(36).substring(7)}.jpg`;
        
        const uploadRes = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/product-images/${fileName}`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_KEY}`,
            'Content-Type': 'image/jpeg'
          },
          body: byteArray
        });
        
        if (uploadRes.ok) {
          const url = `${env.SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/public/product-images/${fileName}`;
          engrave_photo_urls.push(url);
          console.log('[Storage] Upload da personalização com sucesso:', url);
        } else {
          console.error('[Storage] Erro no upload:', await uploadRes.text());
        }
      } catch (e) {
        console.error('[Storage] Exception upload base64:', e);
      }
    }
  }

  // Salva no Supabase
  const orderData = {
    payment_id: String(mpData.id || ''),
    status: (mpData.status || (mpData.error ? 'error' : 'unknown')).toLowerCase(),
    status_detail: mpData.status_detail || mpData.message || '',
    total_amount: cleanPayload.transaction_amount,
    payment_method: cleanPayload.payment_method_id,
    installments: cleanPayload.installments,
    description: cleanPayload.description,
    customer_name: `${body.payer.first_name} ${body.payer.last_name}`,
    customer_email: body.payer.email,
    customer_cpf: body.payer.identification?.number || '',
    customer_phone: body.payer.phone ? `${body.payer.phone.area_code}${body.payer.phone.number}` : '',
    shipping_zip: body.payer.address?.zip_code || '',
    shipping_address: body.payer.address ? `${body.payer.address.street_name}, ${body.payer.address.street_number}` : '',
    shipping_complement: body.payer.address?.complement || '',
    shipping_neighborhood: body.payer.address?.neighborhood || '',
    shipping_city: body.payer.address?.city || '',
    shipping_state: body.payer.address?.state || '',
    affiliate_id: affiliate_id,
    commission_earned: commission_earned,
    engrave_name: body.engrave_name || null,
    engrave_photo_url: engrave_photo_urls.length > 0 ? engrave_photo_urls.join(' | ') : null
  };

  await saveToSupabase(env, orderData);

  // Retorna apenas os campos necessários para o frontend (sem expor dados sensíveis)
  const safeResponse = {
    id:            mpData.id,
    status:        mpData.status,
    status_detail: mpData.status_detail,
    payment_type:  mpData.payment_type_id,
    ...(mpData.status === 'approved' ? {
      date_approved: mpData.date_approved,
    } : {}),
    ...(mpData.point_of_interaction?.transaction_data ? {
      qr_code: mpData.point_of_interaction.transaction_data.qr_code,
      qr_code_base64: mpData.point_of_interaction.transaction_data.qr_code_base64
    } : {}),
    ...(mpData.error ? { error: mpData.error, message: mpData.message } : {}),
  };

  return new Response(JSON.stringify(safeResponse), {
    status: mpResponse.ok ? 200 : mpResponse.status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders },
  });
}

// ——— Processa notificações (webhooks) do MercadoPago ———
async function handleWebhook(request, env) {
  const url = new URL(request.url);
  
  // 1. Tenta ler via Query Params (formato IPN)
  let type = url.searchParams.get('type') || url.searchParams.get('topic');
  let dataId = url.searchParams.get('data.id') || url.searchParams.get('id');

  // 2. Tenta ler via Body JSON (formato Webhook)
  if (!type || !dataId) {
    const body = await request.json().catch(() => ({}));
    type = body.type || body.topic || type;
    dataId = (body.data && body.data.id) || (body.resource ? body.resource.split('/').pop() : null) || dataId;
  }

  console.log('[Webhook] type:', type, '| id:', dataId);

  if (type === 'payment' && dataId) {
    // Aqui você pode:
    //  1. Consultar o pagamento na API do MP para confirmar o status
    //  2. Atualizar sua base de dados (Supabase, por exemplo)
    //  3. Enviar notificação por WhatsApp/e-mail
    //
    // Exemplo: consultar status
    const checkRes = await fetch(`https://api.mercadopago.com/v1/payments/${dataId}`, {
      headers: { 'Authorization': `Bearer ${env.MP_ACCESS_TOKEN}` },
    });
    const payment = await checkRes.json();
    console.log('[Webhook] status final:', payment?.status, '| payer:', payment?.payer?.email);

    // Update status in Supabase
    if (payment && payment.status) {
      await updatePaymentStatusInSupabase(env, dataId, payment.status, payment.status_detail);
    }
  }

  // MP espera 200 OK; se não receber, ele tentará reenviar
  return new Response('OK', { status: 200 });
}

// ——— Funções de integração com o Supabase ———
async function saveToSupabase(env, orderData) {
  const supabaseUrl = env.SUPABASE_URL;
  const supabaseKey = env.SUPABASE_SERVICE_KEY; // USE SERVICE_KEY TO BYPASS RLS
  
  if (!supabaseUrl || !supabaseKey) {
    console.warn('[Supabase] SUPABASE_URL ou SUPABASE_SERVICE_KEY não configuradas em env!');
    return;
  }
  
  try {
    const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/orders`, {
      method: 'POST',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify(orderData)
    });
    
    if (!res.ok) {
      const errText = await res.text();
      console.error('[Supabase] Erro ao salvar pedido:', res.status, errText);
    } else {
      console.log('[Supabase] Pedido salvo com sucesso no Supabase!');
    }
  } catch (err) {
    console.error('[Supabase] Falha de conexão ao salvar no Supabase:', err);
  }
}

async function updatePaymentStatusInSupabase(env, paymentId, status, statusDetail) {
  const supabaseUrl = env.SUPABASE_URL;
  const supabaseKey = env.SUPABASE_SERVICE_KEY;
  
  if (!supabaseUrl || !supabaseKey) {
    console.warn('[Supabase] SUPABASE_URL ou SUPABASE_SERVICE_KEY não configuradas em env!');
    return;
  }
  
  try {
    const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/orders?payment_id=eq.${paymentId}`, {
      method: 'PATCH',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify({
        status: status,
        status_detail: statusDetail
      })
    });
    
    if (!res.ok) {
      const errText = await res.text();
      console.error('[Supabase] Erro ao atualizar status no Supabase:', res.status, errText);
    } else {
      console.log('[Supabase] Status do pedido atualizado com sucesso no Supabase!');
    }
  } catch (err) {
    console.error('[Supabase] Falha de conexão ao atualizar status no Supabase:', err);
  }
}

// ——— Helper: retorna erro em JSON ———
function jsonError(message, status, corsHeaders = {}) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders },
  });
}
