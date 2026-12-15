const fs = require('fs');
const https = require('https');
const path = require('path');
const crypto = require('crypto');

// Configuration
const SITE_URL = "https://ichouse.lk/";
const PROJECT_ID = "pubudueshop-cde28";
const API_KEY = "AIzaSyDl9N6YmDJI9bhhdkeUQPUxWKxIhZhryus";
const LAST_MOD = new Date().toISOString().split('T')[0];

console.log("--- SEO & SSG GENERATOR ---");
console.log(`URL: ${SITE_URL}`);
console.log(`Project: ${PROJECT_ID}`);
console.log(`Date: ${LAST_MOD}`);
console.log("----------------------------");

function createSEOSlug(name, fallback = "item") {
    if (!name) return fallback;
    let slug = name
        .toLowerCase()
        .replace(/[^\w ]+/g, '')
        .replace(/ +/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
    // Cut at word boundary (last dash before 60 chars)
    if (slug.length > 60) {
        const cut = slug.substring(0, 60);
        const lastDash = cut.lastIndexOf('-');
        slug = lastDash > 30 ? cut.substring(0, lastDash) : cut;
    }
    return (slug.replace(/-$/g, '')) || fallback;
}

// Clean common ChatGPT inline LaTeX math (e.g. $V_{DD}$, $R_A = 470\text{ }\Omega$) without affecting normal prices
function cleanInlineLatex(text) {
    if (!text) return '';
    return text.replace(/\$([^\$\n]+?)\$/g, function(match, inner) {
        // Only treat as LaTeX if it contains LaTeX commands, braces, subscripts, or superscripts
        if (!/[\\_{}^]/.test(inner)) return match;
        return inner
            .replace(/\\text\s*\{([^}]*)\}/g, '$1')
            .replace(/\\mathrm\s*\{([^}]*)\}/g, '$1')
            .replace(/\\Omega\b/g, 'Ω')
            .replace(/\\mu\b/g, 'μ')
            .replace(/\\pm\b/g, '±')
            .replace(/\\times\b/g, '×')
            .replace(/\\leq?\b/g, '≤')
            .replace(/\\geq?\b/g, '≥')
            .replace(/\\approx\b/g, '≈')
            .replace(/\\degree\b|\^\\circ/g, '°')
            .replace(/\\_\{([^}]+)\}|_\{([^}]+)\}/g, '<sub>$1$2</sub>')
            .replace(/_([A-Za-z0-9]+)/g, '<sub>$1</sub>')
            .replace(/\^\{([^}]+)\}/g, '<sup>$1</sup>')
            .replace(/\^([A-Za-z0-9+\-]+)/g, '<sup>$1</sup>')
            .replace(/[{}]/g, '')
            .replace(/\\/g, '')
            .trim();
    });
}

function escapeHtmlDesc(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function parseInlineMarkdownSeo(text) {
    if (!text) return '';
    let out = cleanInlineLatex(escapeHtmlDesc(text));
    return out
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/__([^_]+)__/g, '<strong>$1</strong>')
        .replace(/(^|[^\*])\*([^\*]+)\*([^\*]|$)/g, '$1<em>$2</em>$3')
        .replace(/(^|[^_])_([^_]+)_([^_]|$)/g, '$1<em>$2</em>$3')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^\s\)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}

function parseMarkdownTableSeo(lines) {
    if (!lines || lines.length < 2) return '';
    const cleanCells = (row) => {
        const raw = row.split('|');
        const cells = [];
        for (let i = 0; i < raw.length; i++) {
            cells.push(raw[i].trim());
        }
        if (cells.length > 0 && cells[0] === '') cells.shift();
        if (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
        return cells.map(c => parseInlineMarkdownSeo(c));
    };

    const header = cleanCells(lines[0]);
    const bodyRows = [];
    for (let k = 2; k < lines.length; k++) {
        const r = cleanCells(lines[k]);
        if (r.length > 0) bodyRows.push(r);
    }

    let html = '<div class="table-responsive"><table class="spec-table"><thead><tr>';
    for (let h = 0; h < header.length; h++) {
        html += '<th>' + header[h] + '</th>';
    }
    html += '</tr></thead><tbody>';
    for (let b = 0; b < bodyRows.length; b++) {
        html += '<tr>';
        for (let c = 0; c < bodyRows[b].length; c++) {
            html += '<td>' + bodyRows[b][c] + '</td>';
        }
        html += '</tr>';
    }
    html += '</tbody></table></div>';
    return html;
}

// Render markdown-style description to HTML (supports tables, headings, lists, and inline formatting)
function renderDesc(text) {
    if (!text || !String(text).trim()) return '<p style="color:#94a3b8;">No description available.</p>';
    const trimmed = String(text).trim();

    // If already HTML, wrap tables in .table-responsive and return
    if (/<\s*(p|div|table|ul|ol|h[1-6]|blockquote)\b[^>]*>/i.test(trimmed)) {
        return trimmed
            .replace(/<\s*h1\b([^>]*)>/gi, '<h2>').replace(/<\/\s*h1\s*>/gi, '</h2>')
            .replace(/(<table\b[^>]*>[\s\S]*?<\/table>)/gi, function(m) {
                return m.indexOf('table-responsive') !== -1 ? m : '<div class="table-responsive">' + m + '</div>';
            });
    }

    let normalized = trimmed.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    // Reunite orphaned bullets/numbers with their text on the same line
    const bulletCharClass = '[\\u2022\\u25E6\\u25AA\\u25AB\\u2013\\u2014*+\\-]';
    const bulletReunionRegex = new RegExp('(^|\\n)[ \\t]*(' + bulletCharClass + '|\\d+[\\.\\)])[ \\t]*\\n+[ \\t]*([^\\n#|]+)', 'g');
    let prev = '';
    while (prev !== normalized) {
        prev = normalized;
        normalized = normalized.replace(bulletReunionRegex, function(match, prefix, bullet, itemText) {
            return prefix + bullet + ' ' + itemText.trim();
        });
    }

    const lines = normalized.split('\n');
    const result = [];
    let i = 0;

    while (i < lines.length) {
        const line = lines[i].trim();
        if (!line) { i++; continue; }

        // Horizontal Rule
        if (/^(\*{3,}|-{3,}|_{3,})$/.test(line)) {
            result.push('<hr>');
            i++;
            continue;
        }

        // Headings
        const h4Match = line.match(/^####\s+(.+)$/);
        if (h4Match) { result.push('<h4>' + parseInlineMarkdownSeo(h4Match[1]) + '</h4>'); i++; continue; }

        const h3Match = line.match(/^###\s+(.+)$/);
        if (h3Match) { result.push('<h3>' + parseInlineMarkdownSeo(h3Match[1]) + '</h3>'); i++; continue; }

        const h2Match = line.match(/^##?\s+(.+)$/);
        if (h2Match) { result.push('<h2>' + parseInlineMarkdownSeo(h2Match[1]) + '</h2>'); i++; continue; }

        // Markdown Table detection: line contains '|' and next line is a delimiter row
        if (line.indexOf('|') !== -1 && (i + 1 < lines.length) && /^\s*\|?\s*:?-+:?\s*\|/.test(lines[i + 1])) {
            const tableLines = [];
            while (i < lines.length && lines[i].indexOf('|') !== -1) {
                tableLines.push(lines[i]);
                i++;
            }
            result.push(parseMarkdownTableSeo(tableLines));
            continue;
        }

        // Bullet List
        if (/^[•\-\*\+]\s*/.test(line) && line.replace(/^[•\-\*\+]\s*/, '').trim()) {
            let listHtml = '<ul>';
            while (i < lines.length && /^[•\-\*\+]\s*/.test(lines[i].trim()) && lines[i].trim().replace(/^[•\-\*\+]\s*/, '').trim()) {
                const itemText = lines[i].trim().replace(/^[•\-\*\+]\s*/, '').trim();
                listHtml += '<li>' + parseInlineMarkdownSeo(itemText) + '</li>';
                i++;
            }
            listHtml += '</ul>';
            result.push(listHtml);
            continue;
        }

        // Numbered List
        if (/^\d+[\.\)]\s*/.test(line) && line.replace(/^\d+[\.\)]\s*/, '').trim()) {
            let numHtml = '<ol>';
            while (i < lines.length && /^\d+[\.\)]\s*/.test(lines[i].trim()) && lines[i].trim().replace(/^\d+[\.\)]\s*/, '').trim()) {
                const numItemText = lines[i].trim().replace(/^\d+[\.\)]\s*/, '').trim();
                numHtml += '<li>' + parseInlineMarkdownSeo(numItemText) + '</li>';
                i++;
            }
            numHtml += '</ol>';
            result.push(numHtml);
            continue;
        }

        // Paragraph
        const paraLines = [];
        while (i < lines.length) {
            const cur = lines[i].trim();
            if (!cur) break;
            if (/^#{1,4}\s+/.test(cur)) break;
            if (/^[•\-\*\+]\s+/.test(cur)) break;
            if (/^\d+[\.\)]\s+/.test(cur)) break;
            if (/^(\*{3,}|-{3,}|_{3,})$/.test(cur)) break;
            if (cur.indexOf('|') !== -1 && (i + 1 < lines.length) && /^\s*\|?\s*:?-+:?\s*\|/.test(lines[i + 1])) break;

            paraLines.push(parseInlineMarkdownSeo(cur));
            i++;
        }
        if (paraLines.length > 0) {
            result.push('<p>' + paraLines.join('<br>') + '</p>');
        }
    }

    return result.join('\n');
}

async function fetchProducts() {
    const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/shop/inventory?key=${API_KEY}`;
    console.log("📡 Fetching inventory from Firebase...");
    
    return new Promise((resolve, reject) => {
        const req = https.get(url, { timeout: 30000 }, (res) => {
            let data = '';
            res.on('data', (chunk) => data += chunk);
            res.on('end', () => {
                if (res.statusCode !== 200) {
                    console.error("❌ Firebase Error:", res.statusCode, data.substring(0, 200));
                    resolve([]);
                    return;
                }
                try {
                    const json = JSON.parse(data);
                    if (json.fields && json.fields.products && json.fields.products.arrayValue) {
                        const rawProducts = json.fields.products.arrayValue.values || [];
                        console.log(`📦 Raw products in Firebase: ${rawProducts.length}`);
                        const products = rawProducts.map(p => {
                            const f = p.mapValue.fields;
                            // Parse images array
                            let images = [];
                            if (f.images && f.images.arrayValue && f.images.arrayValue.values) {
                                images = f.images.arrayValue.values.map(v => v.stringValue).filter(Boolean);
                            }
                            // Parse keywords
                            let keywords = [];
                            if (f.keywords && f.keywords.arrayValue && f.keywords.arrayValue.values) {
                                keywords = f.keywords.arrayValue.values.map(v => v.stringValue).filter(Boolean);
                            }
                            // Parse tags
                            let tags = [];
                            if (f.tags && f.tags.arrayValue && f.tags.arrayValue.values) {
                                tags = f.tags.arrayValue.values.map(v => v.stringValue).filter(Boolean);
                            }
                            // Parse focus keyword
                            let focusKeyword = (f.focusKeyword ? f.focusKeyword.stringValue : (f.primaryKeyword ? f.primaryKeyword.stringValue : ''));
                            // Parse secondary keywords
                            let secondaryKeywords = [];
                            if (f.secondaryKeywords && f.secondaryKeywords.arrayValue && f.secondaryKeywords.arrayValue.values) {
                                secondaryKeywords = f.secondaryKeywords.arrayValue.values.map(v => v.stringValue).filter(Boolean);
                            }
                            // Parse features
                            let features = [];
                            if (f.features && f.features.arrayValue && f.features.arrayValue.values) {
                                features = f.features.arrayValue.values.map(v => v.stringValue).filter(Boolean);
                            }
                            // Parse specs
                            let specs = {};
                            if (f.specs && f.specs.mapValue && f.specs.mapValue.fields) {
                                Object.entries(f.specs.mapValue.fields).forEach(([k, v]) => {
                                    specs[k] = v.stringValue || v.integerValue || '';
                                });
                            }

                            return {
                                id: (f.id ? (f.id.integerValue || f.id.stringValue) : ''),
                                title: f.title ? f.title.stringValue : '',
                                mainCategory: (f.mainCategory ? f.mainCategory.stringValue : 'General'),
                                subCategory: (f.subCategory ? f.subCategory.stringValue : ''),
                                description: (f.description ? f.description.stringValue : (f.longDescription ? f.longDescription.stringValue : '')),
                                price: (f.price ? (f.price.integerValue || f.price.doubleValue) : 0),
                                stock: (f.stock ? (f.stock.integerValue || 0) : 0),
                                brand: (f.brand ? f.brand.stringValue : ''),
                                modelNumber: (f.modelNumber ? f.modelNumber.stringValue : ''),
                                condition: (f.condition ? f.condition.stringValue : ''),
                                image: images[0] || (f.image ? f.image.stringValue : ''),
                                images: images,
                                keywords: keywords,
                                tags: tags,
                                focusKeyword: focusKeyword,
                                secondaryKeywords: secondaryKeywords,
                                features: features,
                                specs: specs,
                                videoUrl: (f.videoUrl ? f.videoUrl.stringValue : '')
                            };
                        }).filter(p => p.id && p.title); // filter out empty entries
                        console.log(`✅ Extracted ${products.length} valid products.`);
                        // Log last 5 products to verify new ones are included
                        console.log("📋 Last 5 products:", products.slice(-5).map(p => `${p.id}: ${p.title.substring(0,40)}`).join('\n'));
                        resolve(products);
                    } else {
                        console.error("❌ No products array found in Firebase response");
                        console.log("Response keys:", Object.keys(json.fields || {}));
                        resolve([]);
                    }
                } catch (e) {
                    console.error("❌ JSON Parse Error:", e.message);
                    resolve([]);
                }
            });
        });
        req.on('timeout', () => { req.destroy(); console.error("❌ Request timeout"); resolve([]); });
        req.on('error', (err) => { console.error("❌ Request error:", err.message); resolve([]); });
    });
}

// ===== KEY FIX: Inject real SEO content into the HTML body =====
function injectProductContent(page, product, pageUrl) {
    const cleanTitle = (product.title || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const rawDesc = product.description || '';
    const price = parseInt(product.price) || 0;
    const stockStatus = product.stock > 0 ? 'In Stock' : 'Out of Stock';
    const stockColor = product.stock > 0 ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800';
    
    // Breadcrumb Logic
    const mainCat = product.mainCategory || 'General';
    const subCat = product.subCategory || '';
    const mainCatSlug = createSEOSlug(mainCat);
    const subCatSlug = subCat ? createSEOSlug(subCat) : '';
    
    const breadcrumbItems = [
        { name: "Home", item: SITE_URL },
        { name: mainCat, item: `${SITE_URL}${mainCatSlug}/` }
    ];
    if (subCat) {
        breadcrumbItems.push({ name: subCat, item: `${SITE_URL}${mainCatSlug}/${subCatSlug}/` });
    }
    breadcrumbItems.push({ name: product.title.length > 40 ? product.title.substring(0, 40) + '…' : product.title, item: pageUrl });

    const breadcrumbsHtml = breadcrumbItems.map((b, i) => `
        <li class="flex items-center">
            ${i > 0 ? '<svg class="w-3 h-3 text-gray-400 mx-1" fill="currentColor" viewBox="0 0 20 20"><path d="M7.293 14.707a1 1 0 010-1.414L10.586 10l-3.293-3.293a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z"/></svg>' : ''}
            <a href="${b.item}" class="text-sm font-medium ${i === breadcrumbItems.length - 1 ? 'text-gray-500 cursor-default' : 'text-blue-600 hover:text-blue-700'}">${b.name}</a>
        </li>
    `).join('');

    const breadcrumbJsonLd = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": breadcrumbItems.map((b, i) => ({
            "@type": "ListItem",
            "position": i + 1,
            "name": b.name,
            "item": b.item
        }))
    };

    const cleanModel = product.modelNumber ? product.modelNumber.replace(/[\?]/g, '').trim() : '';

    const productJsonLd = {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": product.title,
        "image": (product.images && product.images.length > 0) ? product.images : [product.image],
        "description": rawDesc.substring(0, 5000),
        "sku": `PE-${product.id}`,
        ...(cleanModel ? { "mpn": cleanModel } : {}),
        "itemCondition": "https://schema.org/NewCondition",
        "brand": { "@type": "Brand", "name": product.brand || "IC House" },
        "offers": {
            "@type": "Offer",
            "url": pageUrl,
            "priceCurrency": "LKR",
            "price": price,
            "priceValidUntil": "2027-12-31",
            "itemCondition": "https://schema.org/NewCondition",
            "availability": product.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
            "hasMerchantReturnPolicy": {
                "@type": "MerchantReturnPolicy",
                "applicableCountry": "LK",
                "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
                "merchantReturnDays": 7,
                "returnMethod": "https://schema.org/ReturnByMail",
                "returnFees": "https://schema.org/FreeReturn"
            },
            "shippingDetails": {
                "@type": "OfferShippingDetails",
                "shippingRate": {
                    "@type": "MonetaryAmount",
                    "value": "350",
                    "currency": "LKR"
                },
                "shippingDestination": {
                    "@type": "DefinedRegion",
                    "addressCountry": "LK"
                },
                "deliveryTime": {
                    "@type": "ShippingDeliveryTime",
                    "handlingTime": {
                        "@type": "QuantitativeValue",
                        "minValue": 0,
                        "maxValue": 1,
                        "unitCode": "d"
                    },
                    "transitTime": {
                        "@type": "QuantitativeValue",
                        "minValue": 1,
                        "maxValue": 3,
                        "unitCode": "d"
                    }
                }
            },
            "seller": { "@type": "Organization", "name": "IC House" }
        }
    };

    const specsHtml = Object.entries(product.specs || {}).length > 0
        ? Object.entries(product.specs).map(([k, v], i) => `
            <tr class="${i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}">
                <td class="px-4 py-3 text-sm font-semibold text-gray-700 border-b">${k}</td>
                <td class="px-4 py-3 text-sm text-gray-600 border-b">${v}</td>
            </tr>`).join('')
        : `<tr class="bg-white"><td class="px-4 py-3 text-sm font-semibold text-gray-700 border-b">Category</td><td class="px-4 py-3 text-sm text-gray-600 border-b">${subCat || mainCat}</td></tr>`;

    const seoBlock = `
<!-- ===== PRODUCT PAGE: hide homepage-only sections ===== -->
<style>
  body.standalone-product-page .about-section { display: none !important; }
</style>
<!-- ===== NEW PREMIUM PRODUCT LAYOUT ===== -->
<div class="bg-gray-50 min-h-screen font-['Inter',sans-serif] text-gray-900 pb-20 md:pb-0">
    <!-- Breadcrumbs -->
    <div class="max-w-7xl mx-auto px-4 py-4">
        <nav class="flex" aria-label="Breadcrumb">
            <ol class="inline-flex items-center space-x-1 md:space-x-3">
                ${breadcrumbsHtml}
            </ol>
        </nav>
    </div>

    <!-- Product Main Card -->
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            <div class="flex flex-col md:flex-row">
                <!-- Left: Image Col (40%) -->
                <div class="md:w-2/5 p-6 border-b md:border-b-0 md:border-r border-gray-100 flex flex-col items-center">
                    <div class="w-full aspect-square relative bg-white border border-gray-100 rounded-lg overflow-hidden group" style="cursor:zoom-in;">
                        <img src="${product.image}" alt="${cleanTitle} - Buy in Sri Lanka | IC House" class="w-full h-full object-contain p-4 transition-transform duration-500 group-hover:scale-110" id="main-product-img" loading="eager" onclick="openZoom(this.src)">
                        <div class="absolute bottom-4 right-4 bg-white/80 backdrop-blur-sm px-3 py-1 rounded-full text-xs font-medium text-gray-600 shadow-sm border border-gray-200 md:block hidden">
                            <i class="fas fa-search-plus mr-1"></i> Click to Zoom
                        </div>
                    </div>
                    ${product.images && product.images.length > 1 ? `
                    <div class="flex gap-2 mt-4 overflow-x-auto pb-2 w-full scrollbar-hide">
                        ${product.images.map((img, idx) => `
                            <img src="${img}" alt="${cleanTitle} image ${idx + 1} - IC House Sri Lanka"
                                class="w-20 h-20 object-contain p-1 border-2 ${idx === 0 ? 'border-blue-500' : 'border-gray-100'} rounded-md cursor-pointer hover:border-blue-500 transition-colors bg-white flex-shrink-0"
                                onclick="switchProductImage(this, '${img}')"
                                loading="lazy">
                        `).join('')}
                    </div>` : ''}
                </div>

                <!-- Right: Info Col (60%) -->
                <div class="md:w-3/5 p-8 flex flex-col">
                    <!-- Stock Badge -->
                    <div class="mb-3">
                        <span class="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest ${stockColor}">${stockStatus}</span>
                        ${subCat ? `<span class="ml-2 px-3 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-600">${subCat}</span>` : ''}
                    </div>

                    <!-- Title -->
                    <h1 class="text-2xl md:text-3xl font-extrabold text-gray-900 mb-3 leading-tight">${cleanTitle}</h1>

                    <!-- Price -->
                    <div class="text-3xl font-black text-red-600 mb-4">LKR ${price.toLocaleString()}</div>

                    <!-- Model / Brand -->
                    <div class="flex flex-wrap gap-3 mb-4 text-xs text-gray-500">
                        ${product.brand ? `<span class="bg-gray-50 border border-gray-200 px-3 py-1.5 rounded-full"><i class="fas fa-tag mr-1"></i> ${product.brand}</span>` : ''}
                        ${product.modelNumber ? `<span class="bg-gray-50 border border-gray-200 px-3 py-1.5 rounded-full"><i class="fas fa-barcode mr-1"></i> ${product.modelNumber}</span>` : ''}
                    </div>

                    <!-- Product Tags & Keywords -->
                    ${(product.tags && product.tags.length > 0) ? `
                    <div class="flex flex-wrap gap-2 mb-6">
                        ${product.tags.map(tag => `
                            <a href="/?search=${encodeURIComponent(tag)}" 
                               style="font-size:0.75rem;font-weight:600;color:#2563eb;background:#eff6ff;border:1px solid #bfdbfe;padding:4px 10px;border-radius:20px;text-decoration:none;transition:all 0.2s;"
                               onmouseover="this.style.background='#2563eb';this.style.color='white'"
                               onmouseout="this.style.background='#eff6ff';this.style.color='#2563eb'">
                                #${tag}
                            </a>`).join('')}
                    </div>` : (product.keywords && product.keywords.length > 0 ? `
                    <div class="flex flex-wrap gap-2 mb-6">
                        ${product.keywords.slice(0, 6).map(kw => `
                            <a href="/?search=${encodeURIComponent(kw)}" 
                               style="font-size:0.75rem;font-weight:600;color:#2563eb;background:#eff6ff;border:1px solid #bfdbfe;padding:4px 10px;border-radius:20px;text-decoration:none;transition:all 0.2s;"
                               onmouseover="this.style.background='#2563eb';this.style.color='white'"
                               onmouseout="this.style.background='#eff6ff';this.style.color='#2563eb'">
                                ${kw}
                            </a>`).join('')}
                    </div>` : '')}

                    <!-- Quantity + Buttons -->
                    <div class="mt-auto flex flex-wrap items-end gap-4">
                        <div class="flex flex-col gap-2">
                            <span class="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Quantity</span>
                            <div class="flex items-center border border-gray-200 rounded-lg overflow-hidden h-12 bg-white">
                                <button onclick="if(window.changeQty) changeQty(-1)" class="w-10 h-full hover:bg-gray-50 transition-colors font-bold text-gray-500">-</button>
                                <span id="qty-readout" class="w-12 text-center font-bold text-gray-900 border-x border-gray-100 flex items-center justify-center">1</span>
                                <button onclick="if(window.changeQty) changeQty(1)" class="w-10 h-full hover:bg-gray-50 transition-colors font-bold text-gray-500">+</button>
                            </div>
                        </div>
                        <div class="flex-1 min-w-[200px] flex flex-col gap-2">
                            ${product.stock > 0 ? `
                            <button onclick="if(window.addToCart) addToCart('${product.id}', getSelectedQty())" class="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold h-12 rounded-lg shadow-lg shadow-blue-200 transition-all flex items-center justify-center gap-2 active:scale-95">
                                <i class="fas fa-cart-plus"></i> Add to Cart
                            </button>
                            <button onclick="if(window.addToCart) { addToCart('${product.id}', getSelectedQty()); if(window.toggleCart) toggleCart(true); }" class="w-full bg-green-500 hover:bg-green-600 text-white font-bold h-12 rounded-lg shadow-lg shadow-green-200 transition-all flex items-center justify-center gap-2 active:scale-95">
                                <i class="fab fa-whatsapp"></i> Buy via WhatsApp
                            </button>
                            ` : `
                            <button disabled class="w-full bg-gray-200 text-gray-500 font-bold h-12 rounded-lg cursor-not-allowed flex items-center justify-center gap-2">
                                <i class="fas fa-ban"></i> Out of Stock
                            </button>
                            `}
                        </div>
                    </div>
                    
                    <!-- Share Section -->
                    <div class="share-section mt-6 pt-4 border-t border-gray-100">
                        <div class="flex items-center gap-3">
                            <span class="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Share</span>
                            <div class="flex gap-2">
                                <button id="seo-copy-btn" class="px-4 py-2 bg-gray-50 hover:bg-gray-100 rounded-lg text-xs font-bold text-gray-600 border border-gray-100 transition-all flex items-center gap-1">
                                    <i class="fas fa-link"></i> Copy
                                </button>
                                <button id="seo-fb-btn" class="px-4 py-2 bg-blue-50 hover:bg-blue-100 rounded-lg text-xs font-bold text-blue-600 border border-blue-100 transition-all flex items-center gap-1">
                                    <i class="fab fa-facebook"></i> Facebook
                                </button>
                                <button id="seo-wa-btn" class="px-4 py-2 bg-green-50 hover:bg-green-100 rounded-lg text-xs font-bold text-green-600 border border-green-100 transition-all flex items-center gap-1">
                                    <i class="fab fa-whatsapp"></i> WhatsApp
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- Specs + Description -->
        <div class="mt-8 grid grid-cols-1 md:grid-cols-2 gap-8">
            <div class="flex flex-col gap-6">
                <div class="bg-white p-8 rounded-xl border border-gray-200 shadow-sm">
                    <h2 class="text-xl font-bold mb-6 flex items-center gap-2">
                        <i class="fas fa-list-ul text-blue-500"></i> Specifications
                    </h2>
                    <table class="w-full text-left">
                        <tbody>${specsHtml}</tbody>
                    </table>
                </div>
                
                <!-- Cash on Delivery Banner -->
                <div class="bg-green-50 p-6 rounded-xl border border-green-200 shadow-sm flex flex-col items-center justify-center text-center relative overflow-hidden group cursor-pointer hover:shadow-md transition-all" onclick="window.open('https://wa.me/94789155130', '_blank')">
                    <div class="absolute -right-6 -top-6 w-24 h-24 bg-green-100 rounded-full opacity-50 group-hover:scale-150 transition-transform duration-500"></div>
                    <div class="absolute -left-6 -bottom-6 w-16 h-16 bg-green-100 rounded-full opacity-50 group-hover:scale-150 transition-transform duration-500"></div>
                    <div class="z-10 bg-white w-14 h-14 rounded-full flex items-center justify-center shadow-sm text-green-600 text-2xl mb-3">
                        <i class="fas fa-shipping-fast"></i>
                    </div>
                    <h3 class="z-10 font-bold text-gray-900 text-xl mb-1">Cash on Deliver Available</h3>
                    <p class="z-10 text-sm text-gray-600 mb-4 font-medium">Order now and pay when you receive it!</p>
                    <a href="https://wa.me/94789155130" target="_blank" onclick="event.stopPropagation()" class="z-10 bg-[#25d366] hover:bg-[#20bd5a] text-white font-bold py-3 px-6 rounded-full transition-colors flex items-center gap-2 shadow-md w-full justify-center">
                        <i class="fab fa-whatsapp text-xl"></i> whatsapp 0789155130
                    </a>
                </div>
            </div>

            <div class="bg-white p-8 rounded-xl border border-gray-200 shadow-sm h-fit">
                <h2 class="text-xl font-bold mb-6 flex items-center gap-2">
                    <i class="fas fa-star text-blue-500"></i> Product Description
                </h2>
                <div class="product-description text-gray-600 leading-relaxed" style="line-height:1.8;text-align:left;">
                    ${renderDesc(product.longDescription || product.description || '')}
                </div>
            </div>
        </div>

        <!-- Similar Products (injected by JS at runtime) -->
        <div class="mt-8 mb-24" id="similar-products-section">
            <h2 class="text-xl font-bold mb-6 flex items-center gap-2">
                <i class="fas fa-th-large text-blue-500"></i> Similar Products
            </h2>
            <div id="similar-products-grid" class="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div class="bg-white rounded-xl border border-gray-100 h-48 animate-pulse"></div>
                <div class="bg-white rounded-xl border border-gray-100 h-48 animate-pulse"></div>
                <div class="bg-white rounded-xl border border-gray-100 h-48 animate-pulse"></div>
                <div class="bg-white rounded-xl border border-gray-100 h-48 animate-pulse"></div>
            </div>
        </div>
    </div>
</div>

<!-- Mobile Sticky Bottom Bar -->
<div class="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 p-4 md:hidden flex gap-4 z-[2000] shadow-[0_-4px_10px_rgba(0,0,0,0.05)]">
    ${product.stock > 0 ? `
    <button onclick="if(window.addToCart) addToCart('${product.id}', getSelectedQty())" class="flex-1 bg-blue-600 text-white font-bold py-3 rounded-lg flex items-center justify-center gap-2 active:scale-95 min-h-[48px]">
        <i class="fas fa-cart-plus"></i> Cart
    </button>
    <button onclick="if(window.addToCart) { addToCart('${product.id}', getSelectedQty()); if(window.toggleCart) toggleCart(true); }" class="flex-1 bg-green-500 text-white font-bold py-3 rounded-lg flex items-center justify-center gap-2 active:scale-95 min-h-[48px]">
        <i class="fab fa-whatsapp"></i> Buy
    </button>
    ` : `
    <button disabled class="flex-1 bg-gray-100 text-gray-400 font-bold py-3 rounded-lg flex items-center justify-center gap-2 cursor-not-allowed">
        <i class="fas fa-ban"></i> Out of Stock
    </button>
    `}
</div>

<script type="application/ld+json">${JSON.stringify(breadcrumbJsonLd)}</script>
<script type="application/ld+json">${JSON.stringify(productJsonLd)}</script>
<script>
// Pre-load product data so cart works instantly without waiting for Firebase
window._currentModalProduct = {
    id: '${product.id}',
    title: ${JSON.stringify(product.title)},
    price: ${parseInt(product.price) || 0},
    stock: ${parseInt(product.stock) || 99},
    image: ${JSON.stringify(product.image || '')},
    mainCategory: ${JSON.stringify(product.mainCategory || '')},
    subCategory: ${JSON.stringify(product.subCategory || '')}
};
// Also push into products array once script.js loads
document.addEventListener('DOMContentLoaded', function() {
    if (typeof products !== 'undefined' && !products.find(function(p){ return p.id == window._currentModalProduct.id; })) {
        products.push(window._currentModalProduct);
    }
});

function getSelectedQty() {
    var el = document.getElementById('qty-readout');
    return el ? parseInt(el.textContent) || 1 : 1;
}

// ── Image Switch & Zoom ──────────────────────────────
function switchProductImage(thumb, src) {
    // Update main image
    var main = document.getElementById('main-product-img');
    if (main) main.src = src;
    // Update active thumbnail border
    var thumbs = thumb.parentElement.querySelectorAll('img');
    thumbs.forEach(function(t) {
        t.classList.remove('border-blue-500');
        t.classList.add('border-gray-100');
    });
    thumb.classList.remove('border-gray-100');
    thumb.classList.add('border-blue-500');
}

function openZoom(src) {
    var overlay = document.getElementById('zoom-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'zoom-overlay';
        overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.92);z-index:99999;display:flex;align-items:center;justify-content:center;cursor:zoom-out;';
        overlay.innerHTML = '<img id="zoom-img" style="max-width:92vw;max-height:92vh;object-fit:contain;border-radius:8px;box-shadow:0 25px 60px rgba(0,0,0,0.5);transition:transform 0.2s;" src=""><button onclick="closeZoom()" style="position:absolute;top:16px;right:20px;background:rgba(255,255,255,0.15);border:none;color:white;font-size:1.8rem;cursor:pointer;border-radius:50%;width:44px;height:44px;display:flex;align-items:center;justify-content:center;">✕</button><div style="position:absolute;bottom:20px;left:50%;transform:translateX(-50%);color:rgba(255,255,255,0.6);font-size:0.8rem;">Scroll to zoom • Click to close</div>';
        overlay.addEventListener('click', function(e) { if (e.target === overlay) closeZoom(); });
        document.body.appendChild(overlay);
        // Scroll to zoom
        overlay.addEventListener('wheel', function(e) {
            e.preventDefault();
            var img = document.getElementById('zoom-img');
            var scale = parseFloat(img.dataset.scale || 1);
            scale = Math.min(4, Math.max(1, scale + (e.deltaY < 0 ? 0.2 : -0.2)));
            img.dataset.scale = scale;
            img.style.transform = 'scale(' + scale + ')';
        });
    }
    document.getElementById('zoom-img').src = src;
    document.getElementById('zoom-img').dataset.scale = 1;
    document.getElementById('zoom-img').style.transform = 'scale(1)';
    overlay.style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

function closeZoom() {
    var overlay = document.getElementById('zoom-overlay');
    if (overlay) overlay.style.display = 'none';
    document.body.style.overflow = '';
}
// ── End Image Switch & Zoom ──────────────────────────

// ── Share Buttons ─────────────────────────────────────
(function() {
    var copyBtn = document.getElementById('seo-copy-btn');
    var fbBtn = document.getElementById('seo-fb-btn');
    var waBtn = document.getElementById('seo-wa-btn');
    var pageUrl = window.location.href;
    var productName = ${JSON.stringify(cleanTitle)};

    if (copyBtn) {
        copyBtn.addEventListener('click', function() {
            var btn = this;
            var done = function() {
                var orig = btn.innerHTML;
                btn.innerHTML = '<i class="fas fa-check"></i> Copied!';
                btn.style.background = '#d1fae5';
                btn.style.borderColor = '#10b981';
                btn.style.color = '#065f46';
                setTimeout(function() {
                    btn.innerHTML = orig;
                    btn.style.background = '';
                    btn.style.borderColor = '';
                    btn.style.color = '';
                }, 2000);
            };
            if (navigator.clipboard && window.isSecureContext) {
                navigator.clipboard.writeText(pageUrl).then(done).catch(function() {
                    var ta = document.createElement('textarea');
                    ta.value = pageUrl;
                    ta.style.position = 'fixed';
                    ta.style.opacity = '0';
                    document.body.appendChild(ta);
                    ta.focus(); ta.select();
                    try { document.execCommand('copy'); done(); } catch(e) { alert('Link: ' + pageUrl); }
                    document.body.removeChild(ta);
                });
            } else {
                var ta = document.createElement('textarea');
                ta.value = pageUrl;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.focus(); ta.select();
                try { document.execCommand('copy'); done(); } catch(e) { alert('Link: ' + pageUrl); }
                document.body.removeChild(ta);
            }
        });
    }

    if (fbBtn) {
        fbBtn.addEventListener('click', function() {
            window.open('https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(pageUrl), '_blank', 'noopener,noreferrer,width=600,height=400');
        });
    }

    if (waBtn) {
        waBtn.addEventListener('click', function() {
            var msg = 'Check out this product at IC House: *' + productName + '* | ' + pageUrl;
            window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank', 'noopener,noreferrer');
        });
    }
})();
// ── End Share Buttons ─────────────────────────────────
</script>
`;

    // Inject the SEO block after the navbar - use </nav> as the injection point
    const navEndRegex = /<\/nav>(?:\s*<!--[\s\S]*?-->)*\s*<div class="sticky-search-mobile">[\s\S]*?<\/div>\s*<\/div>/;
    const navSimpleRegex = /<\/nav>/;
    if (page.match(navEndRegex)) {
        page = page.replace(navEndRegex, `</nav>\n${seoBlock}`);
    } else if (page.match(navSimpleRegex)) {
        page = page.replace(navSimpleRegex, `</nav>\n${seoBlock}`);
    } else {
        page = page.replace(/(<body[^>]*>)/, `$1\n${seoBlock}`);
    }
    return page;
}

function injectCategoryContent(page, cat, subCat, products, catUrl) {
    const categoryName = subCat ? `${subCat} - ${cat}` : cat;
    const categoryProducts = products.filter(p =>
        p.mainCategory === cat && (!subCat || p.subCategory === subCat)
    );

    const productListHtml = categoryProducts.map(p => {
        const slug = createSEOSlug(p.title);
        const mainCatSlug = createSEOSlug(p.mainCategory || 'General');
        const subCatSlug = p.subCategory ? createSEOSlug(p.subCategory) : '';
        const pUrlStr = subCatSlug ? `/${mainCatSlug}/${subCatSlug}/${slug}/` : `/${mainCatSlug}/${slug}/`;
        const cleanTitle = (p.title || '').replace(/</g, '&lt;');
        const price = parseInt(p.price) || 0;
        return `
        <div style="border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;background:white;">
            ${p.image ? `<a href="${pUrlStr}"><img src="${p.image}" alt="${cleanTitle} - Buy in Sri Lanka" style="width:100%;height:180px;object-fit:contain;background:#f8fafc;" loading="lazy"></a>` : ''}
            <div style="padding:0.75rem;">
                <a href="${pUrlStr}" style="font-weight:600;color:#0f172a;text-decoration:none;font-size:0.95rem;display:block;margin-bottom:0.25rem;">${cleanTitle}</a>
                <div style="color:#3b82f6;font-weight:700;">LKR ${price.toLocaleString()}</div>
                ${p.stock > 0 ? '<span style="font-size:0.75rem;color:#16a34a;font-weight:600;">✓ In Stock</span>' : '<span style="font-size:0.75rem;color:#dc2626;font-weight:600;">Out of Stock</span>'}
            </div>
        </div>`;
    }).join('');

    const seoBlock = `
<!-- ===== SSR-INJECTED CATEGORY CONTENT FOR SEO ===== -->
<div id="seo-category-content" style="max-width:1100px;margin:2rem auto;padding:1rem 1.5rem;font-family:'Outfit',sans-serif;">
    <nav style="font-size:0.85rem;color:#64748b;margin-bottom:1rem;">
        <a href="/" style="color:#3b82f6;text-decoration:none;">Home</a> &rsaquo;
        ${subCat ? `<a href="/${createSEOSlug(cat)}/" style="color:#3b82f6;text-decoration:none;">${cat}</a> &rsaquo; ${subCat}` : cat}
    </nav>
    <h1 style="font-size:1.8rem;font-weight:800;color:#0f172a;margin-bottom:0.5rem;">${categoryName}</h1>
    <p style="color:#64748b;margin-bottom:1.5rem;">Browse our collection of ${categoryName} components available in Sri Lanka with fast island-wide delivery.</p>
    ${categoryProducts.length > 0
        ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:1.5rem;margin-bottom:2rem;">${productListHtml}</div>`
        : '<p style="color:#64748b;padding:1.5rem 0;">Browse our upcoming stock of original components in Sri Lanka with fast island-wide delivery. Contact us on WhatsApp for orders or part requests.</p>'
    }
    <hr style="border:none;border-top:1px solid #e2e8f0;margin:1.5rem 0;">
    <p style="color:#64748b;font-size:0.85rem;">📦 Fast island-wide delivery | 📞 <a href="tel:+94789155130" style="color:#3b82f6;">+94 78 915 5130</a> | 🏪 Weliweriya, Gampaha</p>
</div>
<!-- ===== END SSR CATEGORY CONTENT ===== -->
`;
    // Inject category SEO block after nav
    const navEndRegex2 = /<\/nav>(?:\s*<!--[\s\S]*?-->)*\s*<div class="sticky-search-mobile">[\s\S]*?<\/div>\s*<\/div>/;
    const navSimpleRegex2 = /<\/nav>/;
    if (page.match(navEndRegex2)) {
        page = page.replace(navEndRegex2, `</nav>\n${seoBlock}`);
    } else if (page.match(navSimpleRegex2)) {
        page = page.replace(navSimpleRegex2, `</nav>\n${seoBlock}`);
    } else {
        page = page.replace(/(<body[^>]*>)/, `$1\n${seoBlock}`);
    }
    return page;
}

// Fix all relative links in footer/nav to absolute paths
function fixLinks(page) {
    // Fix CSS and JS assets
    page = page.replace(/href="styles\.css"/g, 'href="/styles.css"');
    page = page.replace(/src="script\.js"/g, 'src="/script.js"');
    page = page.replace(/href="\/favicon\.png"/g, 'href="/favicon.png"');
    page = page.replace(/src="logo\.png"/g, 'src="/logo.png"');
    
    // Fix ALL relative anchor links to absolute paths
    const staticPages = ['delivery.html', 'faq.html', 'payment.html', 'privacy.html', 'return.html', 'terms.html', 'index.html', 'request-parts.html'];
    staticPages.forEach(sp => {
        const regex = new RegExp(`href="${sp}"`, 'g');
        page = page.replace(regex, `href="/${sp}"`);
    });
    
    // Fix href="privacy.html" inside subdirectories (the broken link bug)
    // These are already caught above but double-ensure absolute
    page = page.replace(/href="(delivery|faq|payment|privacy|return|terms|index)\.html"/g, 'href="/$1.html"');
    
    return page;
}

const MANIFEST_PATH = 'seo-manifest.json';

function loadManifest() {
    try {
        if (fs.existsSync(MANIFEST_PATH)) {
            return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
        }
    } catch (e) {
        console.warn("⚠️ Could not parse seo-manifest.json, creating a new manifest.");
    }
    const manifest = { urls: {} };
    try {
        if (fs.existsSync('sitemap.xml')) {
            const xml = fs.readFileSync('sitemap.xml', 'utf8');
            const regex = /<url>\s*<loc>(https:\/\/ichouse\.lk\/[^<]*)<\/loc>\s*<lastmod>([^<]*)<\/lastmod>/g;
            let match;
            while ((match = regex.exec(xml)) !== null) {
                manifest.urls[match[1]] = { hash: '', lastmod: match[2] };
            }
            console.log(`📋 Seeded manifest with ${Object.keys(manifest.urls).length} existing URLs from sitemap.xml`);
        }
    } catch (err) {
        console.warn("Could not seed from sitemap.xml:", err.message);
    }
    return manifest;
}

function saveManifest(manifest) {
    try {
        fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
        console.log("💾 Updated seo-manifest.json successfully.");
    } catch (e) {
        console.error("❌ Failed to save seo-manifest.json:", e.message);
    }
}

function computeProductHash(p) {
    const raw = `${p.id}::${p.title}::${p.price}::${p.stock}::${p.description || ''}::${(p.images || []).join(',')}`;
    return crypto.createHash('md5').update(raw).digest('hex');
}

function generateSitemap(productList, categoryUrls, manifest) {
    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
    
    const getMod = (url, defaultDate = "2026-09-01") => {
        if (manifest && manifest.urls && manifest.urls[url] && manifest.urls[url].lastmod) {
            return manifest.urls[url].lastmod;
        }
        return defaultDate;
    };

    // Homepage
    xml += `  <url>\n    <loc>${SITE_URL}</loc>\n    <lastmod>${getMod(SITE_URL, "2026-09-01")}</lastmod>\n    <priority>1.0</priority>\n  </url>\n`;

    // Static Pages (including sitemap.html)
    const staticPages = ['delivery.html', 'faq.html', 'payment.html', 'privacy.html', 'return.html', 'terms.html', 'request-parts.html', 'sitemap.html'];
    staticPages.forEach(page => {
        const u = `${SITE_URL}${page}`;
        xml += `  <url>\n    <loc>${u}</loc>\n    <lastmod>${getMod(u, "2026-09-01")}</lastmod>\n    <priority>0.5</priority>\n  </url>\n`;
    });

    // Categories
    categoryUrls.forEach(url => {
        xml += `  <url>\n    <loc>${url}</loc>\n    <lastmod>${getMod(url, "2026-09-01")}</lastmod>\n    <priority>0.8</priority>\n  </url>\n`;
    });

    // Products
    productList.forEach(prod => {
        if (prod.id && prod.title) {
            const slug = createSEOSlug(prod.title);
            const mainCatSlug = createSEOSlug(prod.mainCategory || 'General');
            const subCatSlug = prod.subCategory ? createSEOSlug(prod.subCategory) : '';
            const pUrlStr = subCatSlug ? `${SITE_URL}${mainCatSlug}/${subCatSlug}/${slug}/` : `${SITE_URL}${mainCatSlug}/${slug}/`;
            const modDate = getMod(pUrlStr, LAST_MOD);
            xml += `  <url>\n    <loc>${pUrlStr}</loc>\n    <lastmod>${modDate}</lastmod>\n    <priority>0.9</priority>\n  </url>\n`;
        }
    });

    xml += `</urlset>`;
    fs.writeFileSync('sitemap.xml', xml);
    console.log(`✅ sitemap.xml saved with ${productList.length} products + ${categoryUrls.length} category URLs with stable lastmod!`);
}

function generateHtmlSitemap(productList, categoryMap) {
    console.log("📄 Generating HTML Sitemap (sitemap.html)...");
    let catSections = '';
    
    Object.keys(categoryMap).sort().forEach(cat => {
        const catSlug = createSEOSlug(cat);
        const prodsInCat = productList.filter(p => p.mainCategory === cat);
        if (prodsInCat.length === 0) return;
        
        let prodsHtml = prodsInCat.map(p => {
            const slug = createSEOSlug(p.title);
            const subCatSlug = p.subCategory ? createSEOSlug(p.subCategory) : '';
            const pUrl = subCatSlug ? `/${catSlug}/${subCatSlug}/${slug}/` : `/${catSlug}/${slug}/`;
            const cleanTitle = (p.title || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            return `<li><a href="${pUrl}">${cleanTitle}</a> ${p.price ? `<span class="price">LKR ${parseInt(p.price).toLocaleString()}</span>` : ''}</li>`;
        }).join('');

        catSections += `
        <div class="sitemap-category">
            <h2><a href="/${catSlug}/">${cat}</a> <span class="count">(${prodsInCat.length})</span></h2>
            <ul>${prodsHtml}</ul>
        </div>`;
    });

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>HTML Sitemap - All Products & Categories | IC House</title>
    <meta name="description" content="Complete directory and sitemap of all original electronic components, sensors, ICs and tools available in Sri Lanka at IC House.">
    <link rel="canonical" href="${SITE_URL}sitemap.html">
    <meta name="robots" content="index, follow">
    <link rel="icon" type="image/png" href="/favicon.png">
    <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;700&display=swap" rel="stylesheet">
    <style>
        body { font-family: 'Outfit', sans-serif; background: #f8fafc; color: #1e293b; margin: 0; padding: 0; }
        .sitemap-container { max-width: 1200px; margin: 2rem auto; padding: 0 1.5rem; }
        .sitemap-header { margin-bottom: 2rem; border-bottom: 2px solid #e2e8f0; padding-bottom: 1rem; }
        .sitemap-header h1 { font-size: 2rem; color: #0f172a; margin-bottom: 0.5rem; }
        .sitemap-header p { color: #64748b; font-size: 1rem; }
        .sitemap-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 1.5rem; }
        .sitemap-category { background: white; border: 1px solid #e2e8f0; border-radius: 12px; padding: 1.25rem; box-shadow: 0 1px 3px rgba(0,0,0,0.05); }
        .sitemap-category h2 { font-size: 1.2rem; margin-top: 0; margin-bottom: 0.75rem; border-bottom: 1px solid #f1f5f9; padding-bottom: 0.5rem; }
        .sitemap-category h2 a { color: #2563eb; text-decoration: none; }
        .sitemap-category h2 a:hover { text-decoration: underline; }
        .sitemap-category .count { font-size: 0.85rem; color: #94a3b8; font-weight: normal; }
        .sitemap-category ul { list-style: none; padding-left: 0; margin: 0; max-height: 380px; overflow-y: auto; }
        .sitemap-category li { margin-bottom: 0.4rem; font-size: 0.9rem; line-height: 1.4; display: flex; justify-content: space-between; gap: 0.5rem; }
        .sitemap-category li a { color: #334155; text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .sitemap-category li a:hover { color: #2563eb; text-decoration: underline; }
        .sitemap-category .price { color: #dc2626; font-weight: 600; font-size: 0.8rem; flex-shrink: 0; }
        .back-home { display: inline-block; margin-bottom: 1rem; color: #2563eb; text-decoration: none; font-weight: 600; }
    </style>
</head>
<body>
    <div class="sitemap-container">
        <a href="/" class="back-home">&larr; Back to Home</a>
        <div class="sitemap-header">
            <h1>IC House - Product Directory & Sitemap</h1>
            <p>Complete directory of all original electronic components, sensors, microcontrollers, and ICs available in Sri Lanka.</p>
        </div>
        <div class="sitemap-grid">
            ${catSections}
        </div>
    </div>
</body>
</html>`;

    fs.writeFileSync('sitemap.html', html);
    console.log("✅ HTML sitemap (sitemap.html) saved!");
}

function generateRedirectStubs(redirectMap, livePaths = new Set()) {
    console.log("🛠️ Generating physical redirect stub files for GitHub Pages...");
    let count = 0;
    
    Object.entries(redirectMap).forEach(([oldPath, newPath]) => {
        const cleanOld = oldPath.replace(/^\//, '').replace(/\/$/, '');
        if (!cleanOld) return;
        
        // Never overwrite an active canonical product or category page
        if (livePaths.has(cleanOld)) {
            return;
        }
        
        const targetDir = cleanOld;
        const targetFile = path.join(targetDir, 'index.html');

        // Skip creating brand-new deep stub paths that exceed Windows MAX_PATH safely (404.html still redirects them)
        if (!fs.existsSync(targetFile) && cleanOld.length > 150) {
            return;
        }
        
        fs.mkdirSync(targetDir, { recursive: true });
        
        const fullNewPath = newPath.startsWith('/') ? newPath : `/${newPath}`;
        const canonicalUrl = `${SITE_URL}${newPath.replace(/^\//, '')}`;
        
        const stubHtml = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="refresh" content="0; url=${fullNewPath}">
    <link rel="canonical" href="${canonicalUrl}">
    <meta name="robots" content="noindex, follow">
    <title>Redirecting... | IC House</title>
    <script>window.location.replace("${fullNewPath}");</script>
</head>
<body style="font-family:sans-serif;text-align:center;padding:2rem;">
    <p>Redirecting to <a href="${fullNewPath}">${fullNewPath}</a>...</p>
</body>
</html>`;

        fs.writeFileSync(targetFile, stubHtml);
        count++;
    });
    console.log(`✅ Generated ${count} physical redirect stub pages!`);
}

async function submitToIndexNow(urlList) {
    if (!urlList || urlList.length === 0) return;
    const key = "e8f4c1d6b2a048e9a5c372f1b4d6938a";
    const batch = urlList.slice(0, 1000);
    const body = JSON.stringify({
        host: "ichouse.lk",
        key: key,
        keyLocation: `https://ichouse.lk/${key}.txt`,
        urlList: batch
    });
    console.log(`📡 Submitting ${batch.length} changed URLs to IndexNow...`);
    
    return new Promise((resolve) => {
        const req = https.request({
            hostname: 'api.indexnow.org',
            port: 443,
            path: '/indexnow',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Length': Buffer.byteLength(body)
            },
            timeout: 10000
        }, (res) => {
            console.log(`📡 IndexNow response status: ${res.statusCode}`);
            resolve(res.statusCode);
        });
        req.on('error', (err) => {
            console.warn('⚠️ IndexNow submission warning:', err.message);
            resolve(null);
        });
        req.on('timeout', () => {
            req.destroy();
            resolve(null);
        });
        req.write(body);
        req.end();
    });
}

function generateRobots() {
    const content = `User-agent: *
Allow: /
Disallow: /admin.html
Disallow: /google*.html

# AI Search Engines & Crawlers
User-agent: GPTBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: anthropic-ai
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: Applebot-Extended
Allow: /

User-agent: Amazonbot
Allow: /

User-agent: CCBot
Allow: /

Sitemap: ${SITE_URL}sitemap.xml
`;
    fs.writeFileSync('robots.txt', content);
    console.log('✅ robots.txt saved!');
}

function getOldMpaSlug(title, id) {
    if (!title) return String(id);
    let s = title.toLowerCase().replace(/[^a-z0-9 ]/g, '');
    s = s.trim().replace(/\s+/g, '-');
    if (s.length > 50) {
        s = s.substring(0, 50).replace(/-$/g, '');
    }
    return id ? `${s}-${id}` : s;
}

function getOldStraightSlug60(title) {
    if (!title) return '';
    let s = title.toLowerCase()
        .replace(/[^\w ]+/g, '')
        .replace(/ +/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
    if (s.length > 60) {
        s = s.substring(0, 60).replace(/-$/g, '');
    }
    return s;
}

function getOldLongSlug(title) {
    if (!title) return '';
    let s = title.toLowerCase()
        .replace(/[^\w ]+/g, '')
        .replace(/ +/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
    return s;
}

function collectStaleProductRedirects(livePathById, livePaths, redirectMap) {
    const ignoredRoots = new Set(['.git', '.github', '.vscode', 'assets', 'backend', 'category', 'ic']);
    const scanDir = (dir) => {
        if (!fs.existsSync(dir)) return;
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
            if (!entry.isDirectory()) continue;
            if (dir === '.' && ignoredRoots.has(entry.name)) continue;
            const fullDir = dir === '.' ? entry.name : path.join(dir, entry.name);
            const indexFile = path.join(fullDir, 'index.html');
            if (fs.existsSync(indexFile)) {
                const relPosix = fullDir.split(path.sep).join('/');
                if (!livePaths.has(relPosix)) {
                    const html = fs.readFileSync(indexFile, 'utf8');
                    if (!html.includes('http-equiv="refresh"')) {
                        const m = html.match(/data-product-id="([^"]+)"/);
                        if (m && livePathById[m[1]]) {
                            const newPath = livePathById[m[1]];
                            redirectMap[`/${relPosix}`] = newPath;
                            redirectMap[`/${relPosix}/`] = newPath;
                        }
                    } else if (!redirectMap[`/${relPosix}`]) {
                        const rm = html.match(/http-equiv="refresh" content="0; url=([^"]+)"/);
                        if (rm && rm[1] && rm[1] !== `/${relPosix}/`) {
                            redirectMap[`/${relPosix}`] = rm[1];
                            redirectMap[`/${relPosix}/`] = rm[1];
                        }
                    }
                }
            }
            scanDir(fullDir);
        }
    };
    scanDir('.');
}

function updateRedirects(products, livePaths = new Set(), livePathById = {}) {
    console.log("🔄 Generating dynamic product URL redirects...");
    const redirectMap = {};
    const redirectsList = [];

    products.forEach(p => {
        if (!p.id || !p.title) return;

        const slug = createSEOSlug(p.title);
        const mainCatSlug = createSEOSlug(p.mainCategory || 'General');
        const subCatSlug = p.subCategory ? createSEOSlug(p.subCategory) : '';
        const newPath = subCatSlug ? `/${mainCatSlug}/${subCatSlug}/${slug}/` : `/${mainCatSlug}/${slug}/`;

        // Variations of old paths to redirect:
        const oldPaths = [];

        // 1. Old MPA format
        const oldMpaSlug = getOldMpaSlug(p.title, p.id);
        oldPaths.push(`/products/${oldMpaSlug}`);
        oldPaths.push(`/products/${oldMpaSlug}/`);

        // 2. Old Straight 60 format
        const oldStraightSlug = getOldStraightSlug60(p.title);
        if (oldStraightSlug && oldStraightSlug !== slug) {
            if (subCatSlug) {
                oldPaths.push(`/${mainCatSlug}/${subCatSlug}/${oldStraightSlug}`);
                oldPaths.push(`/${mainCatSlug}/${subCatSlug}/${oldStraightSlug}/`);
            } else {
                oldPaths.push(`/${mainCatSlug}/${oldStraightSlug}`);
                oldPaths.push(`/${mainCatSlug}/${oldStraightSlug}/`);
            }
        }

        // 3. Old Long format
        const oldLongSlug = getOldLongSlug(p.title);
        if (oldLongSlug && oldLongSlug !== slug && oldLongSlug !== oldStraightSlug) {
            if (subCatSlug) {
                oldPaths.push(`/${mainCatSlug}/${subCatSlug}/${oldLongSlug}`);
                oldPaths.push(`/${mainCatSlug}/${subCatSlug}/${oldLongSlug}/`);
            } else {
                oldPaths.push(`/${mainCatSlug}/${oldLongSlug}`);
                oldPaths.push(`/${mainCatSlug}/${oldLongSlug}/`);
            }
        }

        // Add to redirect mapping lists
        oldPaths.forEach(oldP => {
            // Avoid circular redirects or duplicates
            if (oldP !== newPath && oldP !== `${newPath}/` && oldP.replace(/\/$/, '') !== newPath.replace(/\/$/, '')) {
                redirectMap[oldP] = newPath;
                redirectsList.push({
                    source: oldP,
                    destination: newPath,
                    type: 301
                });
            }
        });
    });

    // Catch any remaining legacy non-refresh product pages on disk and map them to their live URL
    collectStaleProductRedirects(livePathById, livePaths, redirectMap);
    Object.entries(redirectMap).forEach(([oldP, newPath]) => {
        if (!redirectsList.some(r => r.source === oldP)) {
            redirectsList.push({ source: oldP, destination: newPath, type: 301 });
        }
    });

    console.log(`📊 Generated ${redirectsList.length} redirect rules for ${products.length} products.`);

    // 1. Write to firebase.json
    try {
        if (fs.existsSync('firebase.json')) {
            const firebaseRaw = fs.readFileSync('firebase.json', 'utf8');
            const firebaseJson = JSON.parse(firebaseRaw);
            
            if (firebaseJson.hosting) {
                firebaseJson.hosting.redirects = redirectsList;
                fs.writeFileSync('firebase.json', JSON.stringify(firebaseJson, null, 4));
                console.log("✅ Rebuilt redirects in firebase.json successfully.");
            } else {
                console.warn("⚠️ firebase.json has no 'hosting' section.");
            }
        } else {
            console.warn("⚠️ firebase.json does not exist in workspace.");
        }
    } catch (err) {
        console.error("❌ Error writing redirects to firebase.json:", err.message);
    }

    // 2. Write to 404.html
    try {
        if (fs.existsSync('404.html')) {
            let html404 = fs.readFileSync('404.html', 'utf8');
            const beginTag = '// BEGIN_REDIRECT_MAP';
            const endTag = '// END_REDIRECT_MAP';

            if (html404.includes(beginTag) && html404.includes(endTag)) {
                const parts1 = html404.split(beginTag);
                const parts2 = parts1[1].split(endTag);
                
                // Construct the redirectMap string
                const mapString = `\n            const redirectMap = ${JSON.stringify(redirectMap, null, 16).replace(/\n\s*}/, '\n            }')};\n            `;
                
                const newHtml = parts1[0] + beginTag + mapString + endTag + parts2[1];
                fs.writeFileSync('404.html', newHtml);
                console.log("✅ Injected redirectMap into 404.html successfully.");
            } else {
                console.warn("⚠️ 404.html does not contain BEGIN_REDIRECT_MAP and END_REDIRECT_MAP placeholders.");
            }
        } else {
            console.warn("⚠️ 404.html does not exist in workspace.");
        }
    } catch (err) {
        console.error("❌ Error injecting redirectMap into 404.html:", err.message);
    }

    // 3. Generate physical meta-refresh HTML stubs for GitHub Pages
    generateRedirectStubs(redirectMap, livePaths);
}

async function run() {
    try {
        const products = await fetchProducts();
        generateRobots();

        const manifest = loadManifest();
        const changedUrls = [];
        const livePaths = new Set();
        const livePathById = {};

        const baseHtml = fs.readFileSync('index.html', 'utf8');
        const generatedBaseHtml = baseHtml
            .replace(/<!-- HOMEPAGE_CONTENT_START -->[\s\S]*?<!-- HOMEPAGE_CONTENT_END -->/, '')
            .replace(/<script type="application\/ld\+json" id="product-structured-data"><\/script>/g, '');
        const urls = [];

        // 1. Generate Product Pages
        console.log("📁 Generating Product Pages with real content...");
        
        products.forEach(p => {
            if (!p.id || !p.title) return;
            const slug = createSEOSlug(p.title);
            const mainCatSlug = createSEOSlug(p.mainCategory || 'General');
            const subCatSlug = p.subCategory ? createSEOSlug(p.subCategory) : '';
            
            const pUrl = subCatSlug ? `${SITE_URL}${mainCatSlug}/${subCatSlug}/${slug}/` : `${SITE_URL}${mainCatSlug}/${slug}/`;
            const pRelPosix = subCatSlug ? `${mainCatSlug}/${subCatSlug}/${slug}` : `${mainCatSlug}/${slug}`;
            const pDir = subCatSlug ? path.join(mainCatSlug, subCatSlug, slug) : path.join(mainCatSlug, slug);
            livePaths.add(pRelPosix);
            livePathById[p.id] = `/${pRelPosix}/`;
            
            fs.mkdirSync(pDir, { recursive: true });

            // Track changes in manifest
            const pHash = computeProductHash(p);
            if (!manifest.urls[pUrl] || manifest.urls[pUrl].hash !== pHash) {
                manifest.urls[pUrl] = { hash: pHash, lastmod: LAST_MOD };
                changedUrls.push(pUrl);
            }

            // Dynamic IC Product Title & Description Template
            const cleanTitle = (p.title || '').replace(/"/g, '&quot;');
            const rawTitle = cleanTitle;
            const coreName = rawTitle.replace(/\s*\|\s*.*$/, '').replace(/\s*–\s*.*$/, '').replace(/\s+DIP-?\d+.*$/i, '').trim();
            const fullTitle = `${coreName} Price in Sri Lanka | IC House`;

            let pkgStr = '';
            const pkgMatch = (rawTitle + ' ' + (p.description || '')).match(/\b(DIP-?\d+|SOP-?\d+|SOIC-?\d+|TSSOP-?\d+|QSOP-?\d+|\d+-Pin QSOP|SOT-?\d+(?:-\d+)?|TO-?\d+[A-Z0-9]*|QFN-?\d+|QFP-?\d+)\b/i);
            if (pkgMatch) pkgStr = ` (${pkgMatch[1]})`;
            const partNum = (p.modelNumber || (coreName.split(/\s+/)[0])).toUpperCase().trim();
            const seoDesc = `Buy original ${partNum}${pkgStr} in Sri Lanka. Check pinout, datasheet, and specs. Fast islandwide delivery from IC House.`;
            
            let page = generatedBaseHtml;

            page = page.replace(/<title>.*?<\/title>/s, `<title>${fullTitle}</title>`);
            page = page.replace(/<meta name="description"\s+content=".*?"/s, `<meta name="description" content="${seoDesc}"`);
            page = page.replace(/<link rel="canonical"\s+href=".*?"/s, `<link rel="canonical" href="${pUrl}"`);
            
            // Keywords meta - product specific (combining focus keyword, tags, category, and secondary keywords)
            const productKeywords = Array.from(new Set([
                p.focusKeyword,
                cleanTitle,
                ...(p.tags || []),
                p.mainCategory,
                p.subCategory,
                p.brand,
                p.modelNumber,
                ...(p.secondaryKeywords || p.keywords || []),
                'Sri Lanka',
                'buy Sri Lanka',
                'IC House',
                'electronic components Sri Lanka',
                'integrated circuits Sri Lanka'
            ].filter(Boolean))).join(', ');
            page = page.replace(/<meta name="keywords"\s+content=".*?"/s, `<meta name="keywords" content="${productKeywords}"`);
            
            // OG Tags
            page = page.replace(/property="og:url"\s+content=".*?"/g, `property="og:url" content="${pUrl}"`);
            page = page.replace(/property="og:title" id="og-title"\s+content=".*?"/g, `property="og:title" id="og-title" content="${fullTitle}"`);
            page = page.replace(/property="og:description" id="og-desc"\s+content=".*?"/g, `property="og:description" id="og-desc" content="${seoDesc}"`);
            page = page.replace(/property="og:image" id="og-image"\s+content=".*?"/g, `property="og:image" id="og-image" content="${p.image}"`);
            
            // Twitter Tags
            page = page.replace(/name="twitter:url"\s+content=".*?"/g, `name="twitter:url" content="${pUrl}"`);
            page = page.replace(/name="twitter:title" id="tw-title"\s+content=".*?"/g, `name="twitter:title" id="tw-title" content="${fullTitle}"`);
            page = page.replace(/name="twitter:description" id="tw-desc"\s+content=".*?"/g, `name="twitter:description" id="tw-desc" content="${seoDesc}"`);
            page = page.replace(/name="twitter:image" id="tw-image"\s+content=".*?"/g, `name="twitter:image" id="tw-image" content="${p.image}"`);
            page = page.replace(/name="twitter:card"\s+content=".*?"/g, `name="twitter:card" content="summary_large_image"`);

            // Fix Firebase SDKs - ensure they are NOT deferred on product pages for instant load
            page = page.replace(/<script\s+(defer\s+)?src="https:\/\/www\.gstatic\.com\/firebasejs/g, '<script src="https://www.gstatic.com/firebasejs');
            // Fix script.js - ensure it is NOT deferred on product pages so buttons work immediately
            page = page.replace(/<script\s+(defer\s+)?src="(\/)?script\.js">/g, '<script src="/script.js">');

            // Fix asset & footer links
            page = fixLinks(page);
            
            // Mark page for JS to auto-open product
            page = page.replace('<body', `<body class="standalone-product-page" data-product-id="${p.id}"`);

            // === INJECT REAL PRODUCT CONTENT (the key fix!) ===
            try {
                page = injectProductContent(page, p, pUrl);
                fs.writeFileSync(path.join(pDir, 'index.html'), page);
            } catch (err) {
                console.error(`❌ Error generating page for product ${p.id} (${p.title}):`, err.message);
            }
        });
        console.log(`✅ ${products.length} product pages generated with real content!`);

        // 2. Generate Category Pages
        console.log("📁 Generating Category Pages with real content...");
        const categoryMap = {};
        products.forEach(p => {
            if (!categoryMap[p.mainCategory]) categoryMap[p.mainCategory] = new Set();
            if (p.subCategory) categoryMap[p.mainCategory].add(p.subCategory);
        });

        // Official 15 IC Main Categories and Subcategories
        const officialICCategories = {
            "Microcontrollers & Processors": [
                "Arduino / AVR / PIC / ARM / ESP",
                "8051 / Zilog / Other MCUs"
            ],
            "Interface & Communication ICs": [
                "RS232 / RS485",
                "CAN Bus",
                "USB Interface",
                "Ethernet / Network ICs"
            ],
            "Linear / Analog ICs": [
                "Operational Amplifiers (Op-Amps)",
                "Comparators",
                "Instrumentation Amplifiers"
            ],
            "Audio Amplifier ICs": [
                "Audio Power Amplifiers",
                "Class D Amplifiers",
                "Audio Preamplifiers",
                "Audio Processing / Codecs",
                "Sound Generator / Melody Generator ICs"
            ],
            "Optocouplers & Isolation ICs": [
                "Optocouplers",
                "Digital Isolators"
            ],
            "Sensors & Special ICs": [
                "Temperature Sensors",
                "Current / Voltage Sensors",
                "ADC / DAC Converters",
                "Hall Effect Sensors"
            ],
            "MOSFET & IGBT Driver ICs": [
                "MOSFET Drivers",
                "IGBT Drivers",
                "Half / Full Bridge Drivers"
            ],
            "Timers & Oscillators": [
                "Timer ICs",
                "Clock ICs / Pulse Generators"
            ],
            "Display & Driver ICs": [
                "LED Display Drivers",
                "LCD Drivers",
                "OLED / Display Controllers"
            ],
            "Protection & Supervisor ICs": [
                "Reset / Supervisor ICs",
                "Battery Protection ICs",
                "Overvoltage / Surge Protection"
            ],
            "Memory ICs": [
                "EEPROM",
                "Flash Memory",
                "SRAM / DRAM"
            ],
            "Voltage Regulators & Power Management": [
                "Linear Voltage Regulators",
                "Switching Regulators / DC-DC",
                "PWM Controller ICs",
                "Battery Charger / Management ICs"
            ],
            "Motor Drivers & Power Control": [
                "DC Motor Drivers",
                "Stepper Motor Drivers",
                "Gate Drivers / IGBT Drivers",
                "IPM / Power Control Modules",
                "Darlington Transistor Arrays / Motor Driver ICs"
            ],
            "RF & Wireless ICs": [
                "Wi-Fi / Bluetooth",
                "RF Transceiver ICs",
                "FM / Radio Receiver ICs"
            ],
            "Logic Gates & Digital ICs": [
                "74HC / 74LS Series",
                "CD4000 CMOS Series",
                "Flip-Flops / Counters"
            ]
        };

        Object.entries(officialICCategories).forEach(([cat, subs]) => {
            if (!categoryMap[cat]) categoryMap[cat] = new Set();
            subs.forEach(s => categoryMap[cat].add(s));
        });

        const categorySEOMap = {
            "Voltage Regulators & Power Management": {
                title: "Voltage Regulator ICs in Sri Lanka | LM7805, LM317 & Switching Regulators - IC House",
                desc: "Buy high-quality Voltage Regulator ICs in Sri Lanka. Wide range of Linear, LDO, and Buck/Boost regulators with datasheets at IC House."
            },
            "Microcontrollers & Processors": {
                title: "Microcontroller ICs & Boards | AVR, PIC, ESP32 & ARM in Sri Lanka - IC House",
                desc: "Shop Microcontrollers in Sri Lanka. Original ATmega, PIC, ESP32, and STM32 ICs available at the best prices with islandwide cash on delivery."
            },
            "Linear / Analog ICs": {
                title: "Linear & Analog ICs in Sri Lanka | Op-Amps, Comparators & Audio - IC House",
                desc: "Buy Linear and Analog ICs in Sri Lanka. Original Operational Amplifiers (Op-Amps), Comparators, and precision analog chips with datasheets at IC House."
            },
            "Motor Drivers & Power Control": {
                title: "Motor Driver ICs in Sri Lanka | Stepper, DC Motor & Gate Drivers - IC House",
                desc: "Shop Motor Driver and Power Control ICs in Sri Lanka. Stepper motor drivers, DC drivers, H-Bridge, and Darlington transistor arrays at IC House."
            },
            "Audio Amplifier ICs": {
                title: "Audio Amplifier ICs in Sri Lanka | Power Amplifiers & Sound Chips - IC House",
                desc: "Buy original Audio Amplifier ICs in Sri Lanka. Class-D amplifier ICs, pre-amps, power audio chips, and sound generators at IC House with fast delivery."
            },
            "Logic Gates & Digital ICs": {
                title: "Logic Gates & Digital ICs in Sri Lanka | 74HC & CD4000 Series - IC House",
                desc: "Shop Digital ICs and Logic Gates in Sri Lanka. Original 74HC, 74LS, and CD4000 series AND, OR, NOT, Flip-Flops & Counter ICs at IC House."
            },
            "Interface & Communication ICs": {
                title: "Interface & Communication ICs in Sri Lanka | RS485, CAN & USB - IC House",
                desc: "Buy Interface and Communication ICs in Sri Lanka. RS232, RS485, CAN Bus transceivers, and USB controller chips with datasheets at IC House."
            },
            "Timers & Oscillators": {
                title: "Timer & Oscillator ICs in Sri Lanka | NE555 & Clock Generators - IC House",
                desc: "Buy Timer ICs and Oscillators in Sri Lanka. Original NE555 precision timers, RTC chips, and clock generator ICs with islandwide delivery from IC House."
            },
            "Optocouplers & Isolation ICs": {
                title: "Optocoupler & Isolator ICs in Sri Lanka | PC817 & Digital Isolators - IC House",
                desc: "Shop Optocouplers and Isolation ICs in Sri Lanka. High-voltage optical isolators, phototransistor outputs, and digital isolators at IC House."
            },
            "MOSFET & IGBT Driver ICs": {
                title: "MOSFET & IGBT Driver ICs in Sri Lanka | Gate Drivers & Bridge ICs - IC House",
                desc: "Buy high-speed MOSFET and IGBT Driver ICs in Sri Lanka. Half-bridge, full-bridge, and high-voltage gate drivers for inverters & SMPS at IC House."
            },
            "Sensors & Special ICs": {
                title: "Sensor & Special ICs in Sri Lanka | Temperature & ADC/DAC Chips - IC House",
                desc: "Shop Sensor ICs and Special Application Chips in Sri Lanka. Temperature sensors, ADC/DAC converters, and Hall effect ICs at IC House."
            },
            "Memory ICs": {
                title: "Memory ICs in Sri Lanka | EEPROM, Flash & SRAM Chips - IC House",
                desc: "Buy original Memory ICs in Sri Lanka. I2C/SPI EEPROM, NOR/NAND Flash, and SRAM chips with datasheets and fast islandwide delivery from IC House."
            },
            "Display & Driver ICs": {
                title: "Display Driver ICs in Sri Lanka | LED, LCD & OLED Drivers - IC House",
                desc: "Shop Display Driver ICs in Sri Lanka. Original 7-segment LED drivers, LCD controllers, and matrix driver ICs with datasheets at IC House."
            },
            "Protection & Supervisor ICs": {
                title: "Protection & Supervisor ICs in Sri Lanka | BMS & Voltage Reset - IC House",
                desc: "Buy Protection and Supervisor ICs in Sri Lanka. Battery management ICs, voltage supervisors, and overvoltage protection chips at IC House."
            },
            "RF & Wireless ICs": {
                title: "RF & Wireless ICs in Sri Lanka | Wi-Fi, Bluetooth & Transceivers - IC House",
                desc: "Shop RF and Wireless ICs in Sri Lanka. 2.4GHz transceivers, Bluetooth, Wi-Fi SOCs, and wireless communication chips at IC House."
            }
        };

        const populatedMainCats = [];
        Object.keys(categoryMap).forEach(cat => {
            const catSlug = createSEOSlug(cat);
            const catUrl = `${SITE_URL}${catSlug}/`;
            const catDir = catSlug;
            fs.mkdirSync(catDir, { recursive: true });
            livePaths.add(catSlug);

            const catCount = products.filter(p => p.mainCategory === cat).length;
            if (catCount > 0) {
                urls.push(catUrl);
                populatedMainCats.push(cat);
            }

            let catPage = generatedBaseHtml;
            const mappedSEO = categorySEOMap[cat] || {
                title: `${cat} in Sri Lanka | IC House`,
                desc: `Buy original ${cat} components in Sri Lanka with datasheets and pinouts. Fast islandwide delivery from IC House.`
            };
            const catSeoTitle = mappedSEO.title;
            const catSeoDesc = mappedSEO.desc;
            catPage = catPage.replace(/<title>.*?<\/title>/s, `<title>${catSeoTitle}</title>`);
            catPage = catPage.replace(/<meta name="description"\s+content=".*?"/s, `<meta name="description" content="${catSeoDesc}"`);
            catPage = catPage.replace(/<link rel="canonical" href=".*?"/s, `<link rel="canonical" href="${catUrl}"`);
            if (catCount === 0) {
                catPage = catPage.replace(/<meta name="robots" content="[^"]*">/, '<meta name="robots" content="noindex, follow">');
            }
            catPage = fixLinks(catPage);
            catPage = catPage.replace('<body', `<body data-category="${cat}"`);

            // === INJECT REAL CATEGORY CONTENT ===
            catPage = injectCategoryContent(catPage, cat, null, products, catUrl);

            fs.writeFileSync(path.join(catDir, 'index.html'), catPage);

            categoryMap[cat].forEach(sub => {
                const subSlug = createSEOSlug(sub);
                const subUrl = `${catUrl}${subSlug}/`;
                const subDir = path.join(catDir, subSlug);
                fs.mkdirSync(subDir, { recursive: true });
                livePaths.add(`${catSlug}/${subSlug}`);

                const subCount = products.filter(p => p.mainCategory === cat && p.subCategory === sub).length;
                if (subCount > 0) {
                    urls.push(subUrl);
                }

                let subPage = generatedBaseHtml;
                const subSeoTitle = `${sub} (${cat}) in Sri Lanka | IC House`;
                const subSeoDesc = `Buy original ${sub} (${cat}) in Sri Lanka with datasheets and pinouts. Fast islandwide delivery from IC House.`;
                subPage = subPage.replace(/<title>.*?<\/title>/s, `<title>${subSeoTitle}</title>`);
                subPage = subPage.replace(/<meta name="description"\s+content=".*?"/s, `<meta name="description" content="${subSeoDesc}"`);
                subPage = subPage.replace(/<link rel="canonical" href=".*?"/s, `<link rel="canonical" href="${subUrl}"`);
                if (subCount === 0) {
                    subPage = subPage.replace(/<meta name="robots" content="[^"]*">/, '<meta name="robots" content="noindex, follow">');
                }
                subPage = fixLinks(subPage);
                subPage = subPage.replace('<body', `<body data-category="${cat}" data-subcategory="${sub}"`);

                // === INJECT REAL SUBCATEGORY CONTENT ===
                subPage = injectCategoryContent(subPage, cat, sub, products, subUrl);

                fs.writeFileSync(path.join(subDir, 'index.html'), subPage);
            });
        });

        // Update index.html with static category links (only populated categories to avoid crawling empty pages)
        const staticLinksHtml = populatedMainCats.map(cat => `<a href="/${createSEOSlug(cat)}/" style="color:#94a3b8;text-decoration:none;">${cat}</a>`).join('\n');
        let newIndexHtml = baseHtml.replace(/<div id="seo-category-links"[^>]*>[\s\S]*?<\/div>/, `<div id="seo-category-links" style="display:flex;flex-wrap:wrap;gap:0.4rem 0.8rem;font-size:0.82rem;">\n${staticLinksHtml}\n</div>`);
        fs.writeFileSync('index.html', newIndexHtml);

        // Prune removed/empty URLs from manifest while keeping active product lastmod dates
        const activeManifestUrls = new Set([
            SITE_URL,
            ...['delivery.html', 'faq.html', 'payment.html', 'privacy.html', 'return.html', 'terms.html', 'request-parts.html', 'sitemap.html'].map(p => `${SITE_URL}${p}`),
            ...urls,
            ...products.filter(p => p.id && p.title).map(p => {
                const s = createSEOSlug(p.title);
                const mc = createSEOSlug(p.mainCategory || 'General');
                const sc = p.subCategory ? createSEOSlug(p.subCategory) : '';
                return sc ? `${SITE_URL}${mc}/${sc}/${s}/` : `${SITE_URL}${mc}/${s}/`;
            })
        ]);
        Object.keys(manifest.urls).forEach(u => {
            if (!activeManifestUrls.has(u)) {
                delete manifest.urls[u];
            }
        });

        updateRedirects(products, livePaths, livePathById);
        generateHtmlSitemap(products, categoryMap);
        generateSitemap(products, urls, manifest);
        saveManifest(manifest);

        if (changedUrls.length > 0) {
            console.log(`🚀 Found ${changedUrls.length} new or updated product URLs. Submitting to IndexNow...`);
            await submitToIndexNow(changedUrls);
        } else {
            console.log("ℹ️ No product changes detected since last build. Sitemaps kept stable.");
        }

        console.log("✨ All tasks completed successfully!");
        console.log(`📊 Summary: ${products.length} product pages + ${urls.length} category pages generated`);
    } catch (e) {
        console.error("🚨 Critical failure:", e.message);
        process.exit(1);
    }
}

run();
