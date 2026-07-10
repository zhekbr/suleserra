let products = [];
const SUPABASE_URL = 'https://pogsxehtdcjyjgwsdqiy.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBvZ3N4ZWh0ZGNqeWpnd3NkcWl5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3NjAzMjMsImV4cCI6MjA5ODMzNjMyM30.KNBxXHBahD3a29iRDJXR_FcgpFSt0xzQur7PuCWDuw0';
const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function loadProductsFromDB() {
    try {
        const { data, error } = await client
            .from('products')
            .select(`*, product_images(image_url, is_cover), product_reviews(reviewer_name, review_text, rating, created_at)`)
            .eq('active', true)
            .order('id', { ascending: true });
        
        if (error) throw error;
        
        products = data.map(dbProd => {
            const cover = dbProd.product_images?.find(img => img.is_cover)?.image_url || 'img/inox_capa.webp';
            const allImages = dbProd.product_images?.map(img => img.image_url) || [cover];
            
            const reviewsData = dbProd.product_reviews || [];
            let calculatedRating = dbProd.rating || '5.0';
            let calculatedReviewsCount = dbProd.reviews_count || 1;
            let formattedReviewsList = [
                { name: 'Cliente Verificado', date: new Date().toLocaleDateString('pt-BR'), text: 'Produto de excelente qualidade!', rating: 5 }
            ];

            if (reviewsData.length > 0) {
                calculatedReviewsCount = reviewsData.length;
                const sum = reviewsData.reduce((acc, r) => acc + r.rating, 0);
                calculatedRating = (sum / calculatedReviewsCount).toFixed(1);
                formattedReviewsList = reviewsData.map(r => ({
                    name: r.reviewer_name,
                    date: new Date(r.created_at).toLocaleDateString('pt-BR'),
                    text: r.review_text,
                    rating: r.rating
                }));
            }
            
            return {
                id: dbProd.id,
                name: dbProd.name,
                price: dbProd.price.toFixed(2).replace('.', ','),
                oldPrice: dbProd.old_price ? dbProd.old_price.toFixed(2).replace('.', ',') : null,
                image: cover,
                images: allImages.length > 0 ? allImages : [cover],
                technicalDetails: dbProd.technical_details,
                discount: dbProd.discount,
                rating: calculatedRating,
                reviews: `(${calculatedReviewsCount} avaliaç${calculatedReviewsCount === 1 ? 'ão' : 'ões'})`,
                reviewsList: formattedReviewsList,
                isHighlight: dbProd.is_highlight,
                variants: (dbProd.variants && Array.isArray(dbProd.variants) && dbProd.variants.length > 0) ? dbProd.variants : undefined
            };
        });
    } catch (err) {
        console.error("Failed to load products from DB:", err);
    }
}

function renderHero() {
    const heroEl = document.getElementById('hero-highlight');
    if (!heroEl) return;
    
    // Find the highlight product, or just use the first one
    let highlightIndex = products.findIndex(p => p.isHighlight);
    if (highlightIndex === -1) highlightIndex = 0;
    
    const hl = products[highlightIndex];
    if (!hl) return;

    heroEl.style.display = 'flex'; // Use flex to match .main-highlight in CSS
    heroEl.onclick = () => openDetails(highlightIndex);

    let discountHtml = '';
    if (hl.discount) {
        discountHtml = `
        <div class="main-badge">
            <span class="badge-text">SUPER DESTAQUE</span>
            <span class="badge-discount">${hl.discount}</span>
        </div>`;
    }

    let oldPriceHtml = hl.oldPrice ? `<span class="old-price">R$ ${hl.oldPrice}</span>` : '';

    heroEl.innerHTML = `
        ${discountHtml}
        <div class="highlight-info">
            <h2>${hl.name}</h2>
            <div class="price-container">
                <span class="price">R$ ${hl.price}</span>
                ${oldPriceHtml}
            </div>
        </div>
        <div class="highlight-image-wrapper">
            <img src="${hl.image}" alt="${hl.name}" class="highlight-image" fetchpriority="high">
        </div>
    `;
}

let currentProduct = null;
window.cart = [];
window.engravingsState = {};
window.engravingsPhotos = {};

// Initialize Carousel
function initCarousel() {
    renderCarouselItems('products-carousel');
    renderCheckoutCarousel();
}

function renderCarouselItems(containerId) {
    const carousel = document.getElementById(containerId);
    if (!carousel) return;
    
    // Find highlight index
    const highlightIndex = products.findIndex(p => p.isHighlight);

    for (let i = 0; i < products.length; i++) {
        // Skip the highlight product from the carousel since it's in the hero
        if (i === highlightIndex && highlightIndex !== -1) continue;
        const prod = products[i];
        
        const card = document.createElement('div');
        card.className = 'product-card';
        card.onclick = () => openDetails(i);

        let discountHTML = '';
        if (prod.discount) {
            discountHTML = `<div class="discount-tag">${prod.discount}</div>`;
        }

        let imgStyle = (prod.name.toLowerCase().includes('alfajor') || prod.name.toLowerCase().includes('teste')) ? 'style="transform: rotate(0deg);"' : '';

        card.innerHTML = `
            ${discountHTML}
            <div class="card-img-wrapper">
                <img src="${prod.image}" alt="${prod.name}" class="card-img" ${imgStyle} loading="lazy">
            </div>
            <div class="card-title">${prod.name}</div>
            <div class="card-rating">
                <i class="ph-fill ph-star"></i> ${prod.rating} <span>${prod.reviews}</span>
            </div>
            <div class="card-price-row">
                <span class="card-price">R$ ${prod.price}</span>
            </div>
        `;
        carousel.appendChild(card);
    }
}

window.renderCheckoutCarousel = function() {
    const carousel = document.getElementById('checkout-products-carousel');
    if (!carousel) return;
    
    carousel.innerHTML = '';
    
    products.forEach((prod, index) => {
        // Skip the product if it is already in the cart
        const inCart = cart.some(item => item.product.id === prod.id);
        if (inCart) return;
        
        const card = document.createElement('div');
        card.className = 'product-card';
        card.onclick = () => addToCart(prod.id);

        let discountHTML = '';
        if (prod.discount) {
            discountHTML = `<div class="discount-tag">${prod.discount}</div>`;
        }

        let favClass = prod.id === 1 ? 'active ph-fill' : 'ph';
        let imgStyle = prod.id === 3 ? 'style="transform: rotate(0deg);"' : '';

        card.innerHTML = `
            ${discountHTML}
            <div class="card-img-wrapper">
                <img src="${prod.image}" alt="${prod.name}" class="card-img" ${imgStyle}>
            </div>
            <div class="card-title">${prod.name}</div>
            <div class="card-rating">
                <i class="ph-fill ph-star"></i> ${prod.rating} <span>${prod.reviews}</span>
            </div>
            <div class="card-price-row">
                <span class="card-price">R$ ${prod.price}</span>
                <button class="card-fav-btn"><i class="${favClass} ph-heart"></i></button>
            </div>
        `;
        carousel.appendChild(card);
    });
}

window.addToCart = function(productId) {
    const prod = products.find(p => p.id === productId);
    if (!prod) return;
    
    // Check if product is already in the cart
    const existing = cart.find(item => item.product.id === prod.id);
    if (existing) {
        if (existing.qty + 1 > 10) {
            window.openWhatsappLimitModal();
            return;
        }
        existing.qty++;
    } else {
        cart.push({ product: prod, qty: 1 });
    }
    
    renderCheckoutCarousel();
    renderCartItems();
    updateCheckoutTotal();
}

window.changeCartQty = function(productId, delta) {
    const item = cart.find(item => item.product.id === productId);
    if (!item) return;
    
    if (delta > 0 && item.qty + delta > 10) {
        window.openWhatsappLimitModal();
        return;
    }
    
    if (item.qty + delta >= 1) {
        item.qty += delta;
    } else {
        // If qty becomes 0, remove it from the cart (unless it's the last item)
        if (cart.length > 1) {
            cart = cart.filter(item => item.product.id !== productId);
        }
    }
    
    renderCheckoutCarousel();
    renderCartItems();
    updateCheckoutTotal();
}

window.openWhatsappLimitModal = function() {
    const modal = document.getElementById('whatsapp-limit-modal');
    if (modal) modal.style.display = 'flex';
}

window.closeWhatsappLimitModal = function() {
    const modal = document.getElementById('whatsapp-limit-modal');
    if (modal) modal.style.display = 'none';
}

window.renderCartItems = function() {
    const container = document.getElementById('checkout-cart-items');
    if (!container) return;
    
    container.innerHTML = '';
    
    cart.forEach(item => {
        const wrapper = document.createElement('div');
        wrapper.className = 'checkout-summary-item-wrapper';
        wrapper.style.background = 'var(--white)';
        wrapper.style.borderRadius = '20px';
        wrapper.style.padding = '16px';
        wrapper.style.marginBottom = '16px';
        wrapper.style.boxShadow = '0 4px 15px rgba(0,0,0,0.03)';
        wrapper.style.display = 'flex';
        wrapper.style.flexDirection = 'column';
        wrapper.style.gap = '12px';
        
        let cardHTML = `
            <div style="display: flex; align-items: center; justify-content: space-between; width: 100%;">
                <div style="display: flex; align-items: center; gap: 16px;">
                    <img src="${item.product.image}" alt="${item.product.name}" class="checkout-thumb" style="margin-right: 0;">
                    <div class="checkout-summary-info">
                        <h3 style="margin-bottom: 4px; font-size: 14px; font-weight: 500;">${item.product.name}</h3>
                        <span style="font-size: 13px; font-weight: 600; color: var(--text-main);">R$ ${item.product.price}</span>
                    </div>
                </div>
                <div class="qty-control">
                    <button type="button" class="qty-btn" onclick="changeCartQty(${item.product.id}, -1)"><i class="ph ph-minus"></i></button>
                    <span class="cart-item-qty" style="font-weight:600; font-size:14px; min-width: 16px; text-align: center;">${item.qty}</span>
                    <button type="button" class="qty-btn" onclick="changeCartQty(${item.product.id}, 1)"><i class="ph ph-plus"></i></button>
                </div>
            </div>
        `;
        
        // Render engraving fields for knives
        if (item.product.name.toLowerCase().includes('faca') || item.product.name.toLowerCase().includes('lâmina')) {
            let engravingsHTML = `<div class="engravings-fields" style="border-top: 1px solid rgba(0,0,0,0.05); padding-top: 12px; display: flex; flex-direction: column; gap: 10px;">`;
            for (let q = 1; q <= item.qty; q++) {
                const inputId = `engraving-${item.product.id}-${q}`;
                const photoId = `engraving-photo-${item.product.id}-${q}`;
                const chkId = `engraving-chk-${item.product.id}-${q}`;
                
                const savedVal = window.engravingsState[inputId] || '';
                const savedChk = window.engravingsState[chkId] || false;
                
                engravingsHTML += `
                    <div class="input-group" style="margin-bottom: 0; background: rgba(0,0,0,0.02); padding: 12px; border-radius: 8px;">
                        <label style="font-size: 11px; font-weight: 500; color: var(--text-secondary); margin-bottom: 4px; display: block;">Gravação na Faca #${q} (Opcional - Grátis)</label>
                        <input type="text" id="${inputId}" class="checkout-engraving-input" placeholder="Nome para gravar na lâmina (Opcional)" value="${savedVal}" maxlength="25" style="width: 100%; padding: 10px 14px; border-radius: 8px; border: 1px solid rgba(0,0,0,0.1); font-size: 13px; background: var(--white); color: var(--text-main); font-family: var(--font-family); margin-bottom: 8px;" oninput="saveEngravingsState()">
                        
                        <label style="display:flex; align-items:center; gap:8px; margin-bottom:8px; font-size:11px; font-weight:600; cursor:pointer;">
                            <input type="checkbox" id="${chkId}" class="checkout-engraving-chk" style="width:14px;height:14px;" ${savedChk ? 'checked' : ''} onchange="toggleEngravingPhoto('${item.product.id}', ${q}, this.checked)">
                            Também quero gravar uma FOTO na lâmina (+ R$ 1,99)
                        </label>
                        
                        <div id="engraving-photo-container-${item.product.id}-${q}" style="display: ${savedChk ? 'block' : 'none'};">
                            <label style="font-size:11px; color:var(--text-secondary); display:block; margin-bottom:4px;">Selecione a foto (1 por faca)</label>
                            <input type="file" id="${photoId}" accept="image/*" style="font-size:12px; width: 100%;" onchange="handleEngravePhotoItem(event, '${item.product.id}', ${q})">
                        </div>
                    </div>
                `;
            }
            engravingsHTML += `</div>`;
            cardHTML += engravingsHTML;
        }
        
        wrapper.innerHTML = cardHTML;
        container.appendChild(wrapper);
    });
    
    updateUpsellVisibility();
}

window.saveEngravingsState = function() {
    const inputs = document.querySelectorAll('.checkout-engraving-input');
    inputs.forEach(input => {
        window.engravingsState[input.id] = input.value;
    });
    const checks = document.querySelectorAll('.checkout-engraving-chk');
    checks.forEach(chk => {
        window.engravingsState[chk.id] = chk.checked;
    });
}

window.toggleEngravingPhoto = function(prodId, q, isChecked) {
    saveEngravingsState();
    const container = document.getElementById(`engraving-photo-container-${prodId}-${q}`);
    if (container) {
        container.style.display = isChecked ? 'block' : 'none';
    }
    updateCheckoutTotal();
}

window.handleEngravePhotoItem = function(event, prodId, q) {
    const file = event.target.files[0];
    const key = `photo-${prodId}-${q}`;
    if (!file) {
        delete window.engravingsPhotos[key];
        return;
    }
    
    const reader = new FileReader();
    reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
            const canvas = document.createElement('canvas');
            const MAX_WIDTH = 800;
            const MAX_HEIGHT = 800;
            let width = img.width;
            let height = img.height;

            if (width > height) {
                if (width > MAX_WIDTH) {
                    height *= MAX_WIDTH / width;
                    width = MAX_WIDTH;
                }
            } else {
                if (height > MAX_HEIGHT) {
                    width *= MAX_HEIGHT / height;
                    height = MAX_HEIGHT;
                }
            }
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);
            
            // Compressa para JPEG com 0.7 de qualidade
            window.engravingsPhotos[key] = canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
}

window.getAllEngraveNames = function() {
    const names = [];
    cart.forEach(item => {
        if (item.product.name.toLowerCase().includes('faca') || item.product.name.toLowerCase().includes('lâmina')) {
            for (let q = 1; q <= item.qty; q++) {
                const val = window.engravingsState[`engraving-${item.product.id}-${q}`];
                if (val && val.trim()) {
                    names.push(`Faca ${item.product.name} (#${q}): ${val.trim()}`);
                }
            }
        }
    });
    return names.length > 0 ? names.join(' | ') : null;
}

window.getAllEngravePhotos = function() {
    const photos = Object.values(window.engravingsPhotos).filter(p => p);
    // Mas precisamos ter certeza que as fotos correspondem aos checkboxes marcados!
    const validPhotos = [];
    cart.forEach(item => {
        if (item.product.name.toLowerCase().includes('faca') || item.product.name.toLowerCase().includes('lâmina')) {
            for (let q = 1; q <= item.qty; q++) {
                const chk = window.engravingsState[`engraving-chk-${item.product.id}-${q}`];
                if (chk) {
                    const base64 = window.engravingsPhotos[`photo-${item.product.id}-${q}`];
                    if (base64) validPhotos.push(base64);
                }
            }
        }
    });
    return validPhotos.length > 0 ? validPhotos : null;
}

window.updateUpsellVisibility = function() {
    const hasKnife = cart.some(item => item.product.id === 0 || item.product.id === 1);
    
    const oilCard = document.getElementById('upsell-oil-card');
    const chkOil = document.getElementById('chk-upsell-oil');
    if (oilCard) {
        if (hasKnife) {
            oilCard.style.display = 'flex';
        } else {
            oilCard.style.display = 'none';
            if (chkOil) chkOil.checked = false;
        }
    }
    
    const standCard = document.getElementById('upsell-stand-card');
    const chkStand = document.getElementById('chk-upsell-stand');
    if (standCard) {
        if (hasKnife) {
            standCard.style.display = 'flex';
        } else {
            standCard.style.display = 'none';
            if (chkStand) chkStand.checked = false;
        }
    }
}

// Navigation Logic
window.openDetails = function(index) {
    const prod = products[index];
    if (!prod) return;
    currentProduct = prod;
    
    // Update details screen content
    const carouselContainer = document.getElementById('detail-image-carousel');
    const indicatorsContainer = document.getElementById('detail-image-indicators');
    
    // Clear carousel
    carouselContainer.innerHTML = '';
    indicatorsContainer.innerHTML = '';

    const imagesToDisplay = prod.images && prod.images.length > 0 ? prod.images : [prod.image];

    imagesToDisplay.forEach((imgSrc, index) => {
        const imgEl = document.createElement('img');
        imgEl.src = imgSrc;
        imgEl.alt = `${prod.name} - Imagem ${index + 1}`;
        imgEl.className = 'product-large-image';
        if (index === 0) imgEl.id = 'detail-image'; // Keep id for checkout sync if needed
        carouselContainer.appendChild(imgEl);

        if (imagesToDisplay.length > 1) {
            const dot = document.createElement('div');
            dot.className = `indicator-dot ${index === 0 ? 'active' : ''}`;
            indicatorsContainer.appendChild(dot);
        }
    });

    if (imagesToDisplay.length > 1) {
        indicatorsContainer.style.display = 'flex';
        carouselContainer.onscroll = () => {
            const scrollLeft = carouselContainer.scrollLeft;
            const itemWidth = carouselContainer.clientWidth;
            const activeIndex = Math.round(scrollLeft / itemWidth);
            
            const dots = indicatorsContainer.querySelectorAll('.indicator-dot');
            dots.forEach((dot, idx) => {
                dot.classList.toggle('active', idx === activeIndex);
            });
        };
        // Reset scroll position
        carouselContainer.scrollLeft = 0;
    } else {
        indicatorsContainer.style.display = 'none';
        carouselContainer.onscroll = null;
    }

    document.getElementById('detail-name').innerText = prod.name;
    document.getElementById('detail-price').innerText = `R$ ${prod.price}`;
    document.getElementById('detail-rating').innerText = prod.rating;
    document.getElementById('detail-reviews-count').innerText = prod.reviews;
    
    const oldPriceEl = document.getElementById('detail-old-price');
    if (prod.oldPrice) {
        oldPriceEl.innerText = `R$ ${prod.oldPrice}`;
        oldPriceEl.style.display = 'inline';
    } else {
        oldPriceEl.style.display = 'none';
    }

    // Default tab
    const optionsBtns = document.querySelectorAll('.options-buttons .option-btn');
    const comprarBtn = optionsBtns[0];
    const detalhesBtn = optionsBtns[1];
    
    // Manage Guia de Manutenção link
    const guideLink = document.querySelector('.guide-link');
    if (guideLink) {
        if (prod.name.toLowerCase().includes('faca')) {
            guideLink.style.display = 'block';
        } else {
            guideLink.style.display = 'none';
        }
    }
    
    // Manage Detalhes and Garantia texts/visibility
    const garantiaBtn = optionsBtns[2];
    if (prod.name.toLowerCase().includes('alfajor') || prod.name.toLowerCase().includes('teste')) {
        detalhesBtn.innerText = 'Detalhes';
        if (garantiaBtn) garantiaBtn.style.display = 'none';
    } else {
        detalhesBtn.innerText = 'Detalhes Técnicos';
        if (garantiaBtn) garantiaBtn.style.display = 'block';
    }
    
    if (prod.variants && prod.variants.length > 0) {
        comprarBtn.style.display = 'block';
        if (comprarBtn) switchTab('comprar', comprarBtn);
    } else {
        comprarBtn.style.display = 'none';
        if (detalhesBtn) switchTab('detalhes', detalhesBtn);
    }
    
    // Change main buy button text dynamically
    const mainBuyBtn = document.getElementById('main-buy-btn');
    if (mainBuyBtn) {
        if (prod.name.toLowerCase().includes('faca') || prod.name.toLowerCase().includes('lâmina')) {
            mainBuyBtn.innerText = 'Quero personalizar com meu nome!';
        } else {
            mainBuyBtn.innerText = 'COMPRAR';
        }
    }

    // Toggle screens
    document.getElementById('home-screen').classList.add('hidden');
    document.getElementById('details-screen').classList.add('active');
}

window.closeDetails = function() {
    document.getElementById('home-screen').classList.remove('hidden');
    document.getElementById('details-screen').classList.remove('active');
}

// Reviews Logic
window.openReviews = function() {
    if (!currentProduct) return;
    
    document.getElementById('rev-big-rating').innerText = currentProduct.rating;
    document.getElementById('rev-total-count').innerText = `Baseado em ${currentProduct.reviews.replace(/\D/g, '')} avaliações`;
    
    renderReviews(currentProduct);
    
    document.getElementById('details-screen').classList.remove('active');
    document.getElementById('reviews-screen').classList.add('active');
}

window.closeReviews = function() {
    document.getElementById('reviews-screen').classList.remove('active');
    document.getElementById('details-screen').classList.add('active');
}

function renderReviews(prod) {
    const listEl = document.getElementById('reviews-list');
    listEl.innerHTML = '';
    
    prod.reviewsList.forEach(rev => {
        let starsHTML = '';
        for (let i = 0; i < rev.rating; i++) {
            starsHTML += '<i class="ph-fill ph-star"></i>';
        }
        
        listEl.innerHTML += `
            <div class="review-card">
                <div class="review-header">
                    <div>
                        <div class="review-author">${rev.name}</div>
                        <div class="review-stars">${starsHTML}</div>
                    </div>
                    <div class="review-date">${rev.date}</div>
                </div>
                <div class="review-text">${rev.text}</div>
            </div>
        `;
    });
}

// Option buttons functionality
document.addEventListener('DOMContentLoaded', async () => {
    await loadProductsFromDB();
    renderHero();
    initCarousel();

    // Preload all product images to prevent delay on openDetails
    setTimeout(() => {
        products.forEach(prod => {
            if (prod.images) {
                prod.images.forEach(imgSrc => {
                    const img = new Image();
                    img.src = imgSrc;
                });
            }
        });
    }, 500); // Small delay to prioritize the main page rendering
});

window.switchTab = function(tabName, btnElement) {
    if (btnElement) {
        const buttons = document.querySelectorAll('.option-btn');
        buttons.forEach(btn => btn.classList.remove('active'));
        btnElement.classList.add('active');
    }

    const tabContent = document.getElementById('tab-content');
    if (!currentProduct) return;

    if (tabName === 'comprar') {
        if (currentProduct.variants && currentProduct.variants.length > 0) {
            let html = `
                <div class="variant-selector">
                    <span class="variant-label">Escolha o modelo:</span>
                    <div class="variant-options">
            `;
            currentProduct.variants.forEach((v, idx) => {
                html += `<button class="variant-btn ${idx === 0 ? 'active' : ''}" onclick="selectVariant(${idx}, this)">${v.name}</button>`;
            });
            html += `</div></div>`;
            tabContent.innerHTML = html;
        } else {
            tabContent.innerHTML = '';
        }
    } else if (tabName === 'detalhes') {
        tabContent.innerHTML = currentProduct.technicalDetails || 'Informações técnicas não disponíveis para este produto.';
    } else if (tabName === 'garantia') {
        tabContent.innerHTML = 'Com garantia vitalícia para uso no churrasco, desde a lâmina ao cabo.';
    } else if (tabName === 'guia') {
        if (currentProduct.name.toLowerCase().includes('inox')) {
            tabContent.innerHTML = `
                <div style="margin-bottom: 16px;">
                    <p style="margin-bottom: 8px;"><strong>Cuidados com sua Faca de Aço Inox</strong></p>
                    <p style="margin-bottom: 12px;">Por ser produzida em aço inoxidável, esta lâmina dispensa o uso de óleo mineral.</p>
                    <p style="margin-bottom: 8px;"><strong>Preserve o Fio Perfeito!</strong></p>
                    <ul style="margin-left: 16px; margin-bottom: 12px; font-size: 13px;">
                        <li style="margin-bottom: 6px;">Não raspe a lâmina na tábua de madeira.</li>
                        <li style="margin-bottom: 6px;">Evite cortes diretos em ossos.</li>
                        <li>Recomendado exclusivamente para uso em <strong>carne crua ou assada</strong>.</li>
                    </ul>
                    <p style="font-size: 12px;">Seguindo estas orientações, sua faca manterá o corte de navalha por muito mais tempo.</p>
                </div>
                <div style="background: rgba(220, 38, 38, 0.04); padding: 16px; border-radius: 12px; border: 1px dashed #dc2626;">
                    <p style="margin-bottom: 8px; color: #dc2626;"><strong>Exponha sua faca com elegância!</strong></p>
                    <div style="display: flex; gap: 12px; margin-bottom: 12px; align-items: center;">
                        <img src="img/suporte.webp" style="width: 80px; height: 60px; object-fit: contain; border-radius: 8px; flex-shrink: 0;">
                        <p style="margin: 0;">Valorize ainda mais a sua Faca Inox com o nosso <strong>Expositor de Madeira Premium</strong>. Ideal para decorar sua área de churrasco e manter sua faca sempre à mão com segurança e estilo.</p>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <div>
                            <span style="text-decoration: line-through; color: var(--text-secondary); font-size: 12px;">De R$ 89,90</span><br>
                            <strong style="color: #dc2626; font-size: 16px;">Por apenas R$ 49,90</strong>
                        </div>
                        <button class="primary-btn" style="padding: 10px 16px; width: auto; font-size: 12px; border-radius: 8px; background-color: #dc2626;" onclick="addStandToCart()">Adicionar!</button>
                    </div>
                </div>
            `;
        } else {
            tabContent.innerHTML = `
                <div style="margin-bottom: 16px;">
                    <p style="margin-bottom: 8px;"><strong>Cuidados com sua Faca de Aço Carbono</strong></p>
                    <p>Para garantir que sua faca dure gerações mantendo um corte excepcional, o segredo está na manutenção. Após o uso, lave e <strong>seque-a perfeitamente</strong>. Jamais guarde a lâmina úmida.</p>
                </div>
                <div style="background: rgba(97, 0, 29, 0.03); padding: 16px; border-radius: 12px; border: 1px dashed var(--accent);">
                    <p style="margin-bottom: 8px; color: var(--accent);"><strong>Prolongue a vida útil da sua lâmina!</strong></p>
                    <div style="display: flex; gap: 12px; margin-bottom: 12px; align-items: center;">
                        <img src="img/oleo.webp" loading="lazy" style="width: 60px; height: 60px; object-fit: contain; border-radius: 8px; flex-shrink: 0;">
                        <p style="margin: 0;">Para uma proteção completa contra oxidação, a hidratação da lâmina é indispensável. Leve nosso <strong>Óleo Mineral Especial para Metal</strong> e mantenha a qualidade da sua faca intacta.</p>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <div>
                            <span style="text-decoration: line-through; color: var(--text-secondary); font-size: 12px;">De R$ 69,90</span><br>
                            <strong style="color: var(--accent); font-size: 16px;">Por apenas R$ 39,90</strong>
                        </div>
                        <button class="primary-btn" style="padding: 10px 16px; width: auto; font-size: 12px; border-radius: 8px;" onclick="addOilToCart()">Eu Quero!</button>
                    </div>
                </div>
                <div style="margin-top: 16px; background: rgba(220, 38, 38, 0.04); padding: 16px; border-radius: 12px; border: 1px dashed #dc2626;">
                    <p style="margin-bottom: 8px; color: #dc2626;"><strong>Exponha sua faca com elegância!</strong></p>
                    <div style="display: flex; gap: 12px; margin-bottom: 12px; align-items: center;">
                        <img src="img/suporte.webp" style="width: 80px; height: 60px; object-fit: contain; border-radius: 8px; flex-shrink: 0;">
                        <p style="margin: 0;">Valorize ainda mais a sua Faca de Aço Carbono com o nosso <strong>Expositor de Madeira Premium</strong>. Ideal para decorar sua área de churrasco e manter sua faca sempre à mão com segurança e estilo.</p>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <div>
                            <span style="text-decoration: line-through; color: var(--text-secondary); font-size: 12px;">De R$ 89,90</span><br>
                            <strong style="color: #dc2626; font-size: 16px;">Por apenas R$ 49,90</strong>
                        </div>
                        <button class="primary-btn" style="padding: 10px 16px; width: auto; font-size: 12px; border-radius: 8px; background-color: #dc2626;" onclick="addStandToCart()">Adicionar!</button>
                    </div>
                </div>
            `;
        }
    }
}

window.selectVariant = function(variantIdx, btnElement) {
    const buttons = document.querySelectorAll('.variant-btn');
    buttons.forEach(btn => btn.classList.remove('active'));
    btnElement.classList.add('active');

    const variant = currentProduct.variants[variantIdx];
    const carouselContainer = document.getElementById('detail-image-carousel');
    const itemWidth = carouselContainer.clientWidth;
    // Scroll to the variant's image index
    carouselContainer.scrollTo({
        left: itemWidth * variant.imageIndex,
        behavior: 'smooth'
    });
}

window.addOilToCart = function() {
    window.oilAdded = true;
    openCheckout();
}

window.addStandToCart = function() {
    window.standAdded = true;
    openCheckout();
}

// Checkout Logic
const UPSELL_OIL_PRICE = 39.90;
const UPSELL_STAND_PRICE = 49.90;
let dynamicFreight = 0;

window.openCheckout = function() {
    if (!currentProduct) return;
    
    // Initialize cart with the currently selected product
    cart = [{ product: currentProduct, qty: 1 }];
    
    const chkOil = document.getElementById('chk-upsell-oil');
    if (chkOil) chkOil.checked = window.oilAdded ? true : false;
    window.oilAdded = false; // Reset
    
    const chkStand = document.getElementById('chk-upsell-stand');
    if (chkStand) chkStand.checked = window.standAdded ? true : false;
    window.standAdded = false; // Reset

    document.getElementById('chk-cep').value = '';
    document.getElementById('freight-msg').innerText = '';
    
    const chkEngraving = document.getElementById('chk-engraving');
    if (chkEngraving) chkEngraving.value = '';
    
    document.getElementById('freight-options').style.display = 'none';
    document.getElementById('freight-options').innerHTML = '';
    document.getElementById('row-freight').style.display = 'none';
    dynamicFreight = 0;
    
    // Render dynamic cart items
    renderCartItems();
    
    // Re-render checkout carousel to filter cart items out
    renderCheckoutCarousel();
    
    updateCheckoutTotal();

    // Toggle screens
    document.getElementById('details-screen').classList.remove('active');
    document.getElementById('checkout-screen').classList.add('active');
}

window.closeCheckout = function() {
    document.getElementById('checkout-screen').classList.remove('active');
    document.getElementById('details-screen').classList.add('active');
}

window.updateCheckoutTotal = function() {
    let subtotal = 0;
    cart.forEach(item => {
        const priceFloat = parseFloat(item.product.price.replace(',', '.'));
        subtotal += priceFloat * item.qty;
    });

    const hasOilUpsell = document.getElementById('chk-upsell-oil') ? document.getElementById('chk-upsell-oil').checked : false;
    const hasStandUpsell = document.getElementById('chk-upsell-stand') ? document.getElementById('chk-upsell-stand').checked : false;
    
    // Count how many photo checkboxes are checked
    let photoCount = 0;
    cart.forEach(item => {
        if (item.product.name.toLowerCase().includes('faca') || item.product.name.toLowerCase().includes('lâmina')) {
            for (let q = 1; q <= item.qty; q++) {
                if (window.engravingsState[`engraving-chk-${item.product.id}-${q}`]) {
                    photoCount++;
                }
            }
        }
    });
    
    document.getElementById('tot-sub').innerText = `R$ ${subtotal.toFixed(2).replace('.', ',')}`;

    if (hasOilUpsell) {
        document.getElementById('row-upsell-oil').style.display = 'flex';
    } else {
        document.getElementById('row-upsell-oil').style.display = 'none';
    }

    if (hasStandUpsell) {
        document.getElementById('row-upsell-stand').style.display = 'flex';
    } else {
        document.getElementById('row-upsell-stand').style.display = 'none';
    }
    
    const rowEngrave = document.getElementById('row-engrave');
    if (rowEngrave) {
        if (photoCount > 0) {
            rowEngrave.style.display = 'flex';
            // Atualiza o texto da row para mostrar a qtde
            rowEngrave.innerHTML = `<span>Personalização de Fotos (${photoCount}x)</span><span>R$ ${(photoCount * 1.99).toFixed(2).replace('.', ',')}</span>`;
        } else {
            rowEngrave.style.display = 'none';
        }
    }
    
    const total = subtotal + dynamicFreight + (hasOilUpsell ? UPSELL_OIL_PRICE : 0) + (hasStandUpsell ? UPSELL_STAND_PRICE : 0) + (photoCount * 1.99);
    document.getElementById('tot-final').innerText = `R$ ${total.toFixed(2).replace('.', ',')}`;

    if (typeof window.updateMercadoPagoAmount === 'function') {
        window.updateMercadoPagoAmount();
    }
}

window.calculateFreight = async function(cepValue) {
    const cep = cepValue.replace(/\D/g, '');
    const msgEl = document.getElementById('freight-msg');
    const optionsEl = document.getElementById('freight-options');
    
    if (cep.length !== 8) {
        msgEl.innerText = '';
        optionsEl.style.display = 'none';
        dynamicFreight = 0;
        document.getElementById('row-freight').style.display = 'none';
        updateCheckoutTotal();
        return;
    }
    
    msgEl.innerText = 'Calculando...';
    msgEl.style.color = 'var(--text-secondary)';
    optionsEl.style.display = 'none';
    
    let uf = '';
    let localidade = 'sua região';
    let viaCepFailed = false;
    
    try {
        const response = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
        if (!response.ok) throw new Error('ViaCEP error');
        const data = await response.json();
        
        if (data.erro || data.erro === "true") {
            viaCepFailed = true;
        } else {
            // Auto-fill address fields if available
            if (data.logradouro) document.getElementById('chk-street').value = data.logradouro;
            if (data.bairro) document.getElementById('chk-neighborhood').value = data.bairro;
            uf = data.uf;
            localidade = data.localidade;
        }
    } catch (error) {
        viaCepFailed = true;
    }
    
    // Fallback: se o ViaCEP falhar ou não encontrar, estimamos a UF pelo primeiro dígito do CEP
    if (viaCepFailed) {
        const firstDigit = cep.charAt(0);
        if (firstDigit === '0' || firstDigit === '1') uf = 'SP';
        else if (firstDigit === '2') uf = 'RJ'; // RJ/ES
        else if (firstDigit === '3') uf = 'MG';
        else if (['4', '5', '6'].includes(firstDigit)) uf = 'BA'; // Nordeste/Norte placeholder
        else if (firstDigit === '7') uf = 'DF'; // Centro Oeste placeholder
        else if (firstDigit === '8') uf = 'PR'; // PR/SC
        else if (firstDigit === '9') uf = 'RS';
        else uf = 'SP'; // Default safe fallback
        
        localidade = 'Não Detectada';
        msgEl.innerText = 'CEP preenchido (busque manual se necessário).';
    } else {
        msgEl.innerText = `Opções para ${localidade}/${uf}:`;
    }
    
    window.detectedUf = uf;
    window.detectedCity = localidade;
    
    msgEl.style.color = '#2e7d32'; // Green success color
    
    let baseFreight = 0;
    if (uf === 'RS') {
        baseFreight = 15.90;
    } else if (['SC', 'PR'].includes(uf)) {
        baseFreight = 19.90;
    } else if (['SP', 'RJ', 'MG', 'ES'].includes(uf)) {
        baseFreight = 24.90;
    } else if (['MS', 'MT', 'GO', 'DF'].includes(uf)) {
        baseFreight = 34.90;
    } else {
        baseFreight = 49.90;
    }
    
    const pacValue = baseFreight * 1.25;
    const sedexValue = baseFreight * 1.80;
    
    // Default to PAC
    dynamicFreight = pacValue;
    
    optionsEl.innerHTML = `
        <label class="freight-option">
            <div class="freight-option-left">
                <input type="radio" name="shipping-method" value="${pacValue}" onchange="selectFreight(this.value)" checked> PAC (7-10 dias)
            </div>
            <div class="freight-option-price">R$ ${pacValue.toFixed(2).replace('.', ',')}</div>
        </label>
        <label class="freight-option">
            <div class="freight-option-left">
                <input type="radio" name="shipping-method" value="${sedexValue}" onchange="selectFreight(this.value)"> SEDEX (3 dias)
            </div>
            <div class="freight-option-price">R$ ${sedexValue.toFixed(2).replace('.', ',')}</div>
        </label>
    `;
    optionsEl.style.display = 'flex';
    
    document.getElementById('tot-freight').innerText = `R$ ${dynamicFreight.toFixed(2).replace('.', ',')}`;
    document.getElementById('row-freight').style.display = 'flex';
    
    updateCheckoutTotal();
}

window.selectFreight = function(val) {
    dynamicFreight = parseFloat(val);
    document.getElementById('tot-freight').innerText = `R$ ${dynamicFreight.toFixed(2).replace('.', ',')}`;
    updateCheckoutTotal();
}

window.isValidCPF = function(cpf) {
    cpf = cpf.replace(/[^\d]+/g,'');
    if(cpf == '') return false;
    if (cpf.length != 11 || 
        cpf == "00000000000" || 
        cpf == "11111111111" || 
        cpf == "22222222222" || 
        cpf == "33333333333" || 
        cpf == "44444444444" || 
        cpf == "55555555555" || 
        cpf == "66666666666" || 
        cpf == "77777777777" || 
        cpf == "88888888888" || 
        cpf == "99999999999")
            return false;
    let add = 0;
    for (let i=0; i < 9; i ++)
        add += parseInt(cpf.charAt(i)) * (10 - i);
    let rev = 11 - (add % 11);
    if (rev == 10 || rev == 11)
        rev = 0;
    if (rev != parseInt(cpf.charAt(9)))
        return false;
    add = 0;
    for (let i = 0; i < 10; i ++)
        add += parseInt(cpf.charAt(i)) * (11 - i);
    rev = 11 - (add % 11);
    if (rev == 10 || rev == 11)
        rev = 0;
    if (rev != parseInt(cpf.charAt(10)))
        return false;
    return true;
}

window.finalizeCheckout = function() {
    const cpfInput = document.getElementById('chk-cpf');
    if (!isValidCPF(cpfInput.value)) {
        alert("CPF Inválido. Por favor, verifique os números digitados.");
        cpfInput.style.borderColor = "var(--accent-red)";
        cpfInput.focus();
        return;
    } else {
        cpfInput.style.borderColor = "";
    }

    // Form HTML already has 'required' attributes, so the browser validates fields.
    // If this function is called (onsubmit), it means inputs are filled.
    const finalTotal = document.getElementById('tot-final').innerText;
    alert(`Compra confirmada!\nValor Total: ${finalTotal}\nPronto para gerar link do gateway de pagamento.`);
}
