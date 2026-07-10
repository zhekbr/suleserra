const SUPABASE_URL = "https://pogsxehtdcjyjgwsdqiy.supabase.co";
const SERVICE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBvZ3N4ZWh0ZGNqeWpnd3NkcWl5Iiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc4Mjc2MDMyMywiZXhwIjoyMDk4MzM2MzIzfQ.z5TpPxn7DjrznO3hRUMowRqKy3MbEZtf1RwRo8yMWCE";

const products = [
    {
        name: 'Faca Churrasco 10" Inox',
        price: 169.90,
        old_price: 389.00,
        image: 'img/inox_capa.webp',
        technical_details: 'Faca Churrasco de 10 polegadas forjada em aço inox, estrutura full tang. Cabo misto premium em madeira e osso bovino. Perfeita para os cortes mais exigentes do seu churrasco.',
        discount: '56% off',
        is_highlight: true
    },
    {
        name: 'Faca Campeira 9" Carbono',
        price: 149.90,
        old_price: 299.00,
        image: 'img/campeira.webp',
        technical_details: 'Faca Campeira 9" em aço carbono de alta dureza. Ideal para quem busca manter o fio sempre agressivo no lombo, no churrasco ou na lida.',
        discount: '50% off',
        is_highlight: false
    },
    {
        name: 'Faca Gaúcha 8" Inox',
        price: 129.90,
        old_price: 249.00,
        image: 'img/gaucha.webp',
        technical_details: 'A clássica Faca Gaúcha de 8 polegadas forjada em aço cirúrgico. Cabo em madeira de lei. Corte macio e duradouro, resistente à ferrugem.',
        discount: '47% off',
        is_highlight: false
    },
    {
        name: 'Conjunto Faca e Chaira',
        price: 199.90,
        old_price: 450.00,
        image: 'img/chaira.webp',
        technical_details: 'Faca 10" forjada acompanhada de Chaira profissional estriada de 10", com cabos combinando. O kit perfeito para fatiar carnes em grandes eventos sem nunca perder o corte.',
        discount: '55% off',
        is_highlight: false
    },
    {
        name: 'Faca Picanheira 9" inox',
        price: 219.90,
        old_price: 349.00,
        image: 'img/inox.webp',
        technical_details: 'Faca Picanheira 9" forjada em aço inox (full tang) para resistência extrema e corte impecável. Cabo premium de materiais nobres (osso, chifre, madeira e resina). O equipamento definitivo para elevar o seu churrasco!',
        discount: '37% off',
        is_highlight: false
    },
    {
        name: 'Produto Teste',
        price: 9.96,
        old_price: 9.96,
        image: 'img/alfajor.webp',
        technical_details: 'Produto teste de baixo valor (R$ 9,96) exclusivo para validação do sistema de pagamentos Mercado Pago e cálculo de comissões de afiliados.',
        discount: '0% off',
        is_highlight: false
    }
];

async function run() {
    for (const p of products) {
        // 1. Insert product
        const prodData = {
            name: p.name,
            price: p.price,
            old_price: p.old_price,
            technical_details: p.technical_details,
            discount: p.discount,
            is_highlight: p.is_highlight,
            active: true
        };

        const res = await fetch(`${SUPABASE_URL}/rest/v1/products`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': SERVICE_KEY,
                'Authorization': `Bearer ${SERVICE_KEY}`,
                'Prefer': 'return=representation'
            },
            body: JSON.stringify(prodData)
        });

        if (!res.ok) {
            console.error(`Error inserting ${p.name}:`, await res.text());
            continue;
        }

        const data = await res.json();
        const newId = data[0].id;
        console.log(`Inserted ${p.name} with ID ${newId}`);

        // 2. Insert image
        const imgData = {
            product_id: newId,
            image_url: p.image,
            is_cover: true
        };

        const imgRes = await fetch(`${SUPABASE_URL}/rest/v1/product_images`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': SERVICE_KEY,
                'Authorization': `Bearer ${SERVICE_KEY}`
            },
            body: JSON.stringify(imgData)
        });

        if (!imgRes.ok) {
            console.error(`Error inserting image for ${p.name}:`, await imgRes.text());
        }
    }
    console.log("Finished!");
}

run();
