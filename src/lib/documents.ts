import type {
  BusinessProfile,
  DocumentBrandingSnapshot,
  Invoice,
  LanguagePreference,
  Sale
} from '../types';
import { getSessionToken } from './api';
import { money } from './format';
import { whatsappUrl } from './customerCrm';
import { localeForLanguage, t } from './language';

function escapeHtml(value: string | number | undefined | null) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

export function createBrandingSnapshot(
  business: BusinessProfile
): DocumentBrandingSnapshot {
  return {
    businessName: business.businessName,
    category: business.category,
    phone: business.phone,
    address: business.address,
    logoUrl: business.logoUrl || undefined,
    capturedAt: new Date().toISOString()
  };
}

export function resolveDocumentBranding(
  business: BusinessProfile,
  snapshot?: DocumentBrandingSnapshot
): {
  businessName: string;
  category: string;
  phone: string;
  address: string;
  logoUrl?: string;
} {
  if (snapshot?.businessName) {
    return {
      businessName: snapshot.businessName,
      category: snapshot.category || business.category || '',
      phone: snapshot.phone ?? business.phone ?? '',
      address: snapshot.address ?? business.address ?? '',
      logoUrl: snapshot.logoUrl || undefined
    };
  }
  return {
    businessName: business.businessName,
    category: business.category,
    phone: business.phone,
    address: business.address,
    logoUrl: business.logoUrl || undefined
  };
}

async function resolveInlineLogoDataUrl(
  logoUrl?: string
): Promise<string | undefined> {
  if (!logoUrl) return undefined;
  if (logoUrl.startsWith('data:image/')) return logoUrl;
  try {
    const token = getSessionToken();
    const headers: Record<string, string> = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const resp = await fetch(logoUrl, {
      credentials: 'include',
      headers
    });
    if (!resp.ok) return undefined;
    const blob = await resp.blob();
    return await new Promise<string | undefined>(resolve => {
      const reader = new FileReader();
      reader.onload = () =>
        resolve(typeof reader.result === 'string' ? reader.result : undefined);
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

function businessInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return (words[0]?.slice(0, 2) || 'B').toUpperCase();
}

function baseStyles() {
  return `
    :root{font-family:Inter,Arial,sans-serif;color:#17231d;background:#fff}
    *{box-sizing:border-box}body{margin:0;padding:34px;background:#f5f7f6}.sheet{max-width:820px;margin:auto;background:#fff;border:1px solid #dfe7e2;border-radius:18px;padding:34px;box-shadow:0 18px 55px rgba(9,44,28,.08)}
    .brand{display:flex;align-items:center;gap:14px}.logo{width:52px;height:52px;border-radius:14px;background:#065f46;color:white;display:grid;place-items:center;font-weight:900;font-size:20px;flex:0 0 auto}.business-logo-img{width:52px;height:52px;border-radius:14px;object-fit:cover;border:1px solid #dfe7e2;background:#f8faf9;flex:0 0 auto}.brand b{font-size:20px;display:block}.muted{color:#6b7a72;font-size:13px}.top{display:flex;justify-content:space-between;gap:24px;align-items:flex-start;border-bottom:1px solid #e3e9e5;padding-bottom:22px}.doc-title{text-align:right}.doc-title h1{margin:0;font-size:28px}.doc-title span{color:#065f46;font-weight:700}.meta{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:26px 0}.box{background:#f8faf9;border:1px solid #e1e8e4;border-radius:14px;padding:16px}.box h3{margin:0 0 8px;font-size:12px;letter-spacing:.08em;color:#718078;text-transform:uppercase}.box p{margin:3px 0}.table{width:100%;border-collapse:collapse;margin-top:20px}.table th{background:#065f46;color:white;text-align:left;padding:12px;font-size:12px}.table td{padding:13px 12px;border-bottom:1px solid #e8eeea}.right{text-align:right}.totals{margin-left:auto;width:min(360px,100%);margin-top:22px}.total-row{display:flex;justify-content:space-between;padding:8px 0}.grand{border-top:2px solid #17231d;margin-top:8px;padding-top:13px;font-size:20px;font-weight:800}.foot{margin-top:34px;padding-top:18px;border-top:1px solid #e3e9e5;font-size:12px;color:#6d7c74;display:flex;justify-content:space-between;gap:20px}.status{display:inline-block;padding:6px 10px;border-radius:999px;background:#e6f5ec;color:#075338;font-weight:700;text-transform:capitalize}.actions{max-width:820px;margin:16px auto;display:flex;gap:10px;justify-content:flex-end}.actions button{border:0;border-radius:10px;padding:11px 16px;font-weight:700;cursor:pointer}.primary{background:#065f46;color:white}.secondary{background:white;border:1px solid #dfe7e2!important;color:#17231d}@media print{body{padding:0;background:#fff}.sheet{border:0;box-shadow:none;padding:10px}.actions{display:none}}
  `;
}

function shell(title: string, content: string, language: LanguagePreference) {
  const tr = (key: string) => t(language, key);
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>${baseStyles()}</style></head><body>${content}<div class="actions"><button class="secondary" onclick="window.close()">${escapeHtml(tr('Close'))}</button><button class="primary" onclick="window.print()">${escapeHtml(tr('Print / Save PDF'))}</button></div></body></html>`;
}

function businessHeader(
  branding: ReturnType<typeof resolveDocumentBranding>,
  inlineLogoSrc?: string
) {
  const logoSrc = inlineLogoSrc || branding.logoUrl;
  const initials = escapeHtml(businessInitials(branding.businessName));
  const badge = logoSrc
    ? `<img class="business-logo-img" src="${escapeHtml(logoSrc)}" alt="${escapeHtml(branding.businessName)}" onerror="this.outerHTML='<div class=&quot;logo&quot;>${initials}</div>'">`
    : `<div class="logo">${initials}</div>`;
  return `<div class="brand">${badge}<div><b>${escapeHtml(branding.businessName)}</b><div class="muted">${escapeHtml(branding.category || branding.phone)}</div></div></div>`;
}

export function receiptHtml(
  business: BusinessProfile,
  sale: Sale,
  language: LanguagePreference = 'en',
  inlineLogoSrc?: string
) {
  const tr = (key: string) => t(language, key);
  const locale = localeForLanguage(language);
  const branding = resolveDocumentBranding(business, sale.brandingSnapshot);
  const receiptNo = `RCPT-${sale.id.slice(0, 8).toUpperCase()}`;
  const content = `<main class="sheet">
    <div class="top">${businessHeader(branding, inlineLogoSrc)}<div class="doc-title"><h1>${escapeHtml(tr('Sales Receipt'))}</h1><span>${escapeHtml(receiptNo)}</span></div></div>
    <div class="meta">
      <div class="box"><h3>${escapeHtml(tr('Business'))}</h3><p><strong>${escapeHtml(branding.businessName)}</strong></p><p>${escapeHtml(branding.address)}</p><p>${escapeHtml(branding.phone)}</p></div>
      <div class="box"><h3>${escapeHtml(tr('Receipt details'))}</h3><p>${escapeHtml(tr('Date'))}: ${escapeHtml(new Date(sale.createdAt).toLocaleString(locale))}</p><p>${escapeHtml(tr('Payment'))}: ${escapeHtml(sale.paymentMethod)}</p><p>${escapeHtml(tr('Customer'))}: ${escapeHtml(sale.customer || tr('Walk-in customer'))}</p></div>
    </div>
    <table class="table"><thead><tr><th>${escapeHtml(tr('Item'))}</th><th>${escapeHtml(tr('Qty'))}</th><th class="right">${escapeHtml(tr('Unit price'))}</th><th class="right">${escapeHtml(tr('Amount'))}</th></tr></thead><tbody><tr><td>${escapeHtml(sale.itemName)}</td><td>${sale.quantity}</td><td class="right">${escapeHtml(money(sale.unitPrice))}</td><td class="right">${escapeHtml(money(sale.total))}</td></tr></tbody></table>
    <div class="totals"><div class="total-row grand"><span>${escapeHtml(tr('Total paid'))}</span><span>${escapeHtml(money(sale.total))}</span></div></div>
    <div class="foot"><span>${escapeHtml(tr('Thank you for your business.'))}</span><span>${escapeHtml(tr('Generated with OjaFlow'))}</span></div>
  </main>`;
  return shell(`${branding.businessName} ${tr('Receipt')}`, content, language);
}

export function invoiceHtml(
  business: BusinessProfile,
  invoice: Invoice,
  language: LanguagePreference = 'en',
  inlineLogoSrc?: string
) {
  const tr = (key: string) => t(language, key);
  const locale = localeForLanguage(language);
  const branding = resolveDocumentBranding(business, invoice.brandingSnapshot);
  const rows = invoice.items
    .map(
      item =>
        `<tr><td>${escapeHtml(item.description)}</td><td>${item.quantity}</td><td class="right">${escapeHtml(money(item.unitPrice))}</td><td class="right">${escapeHtml(money(item.quantity * item.unitPrice))}</td></tr>`
    )
    .join('');
  const content = `<main class="sheet">
    <div class="top">${businessHeader(branding, inlineLogoSrc)}<div class="doc-title"><h1>${escapeHtml(tr('Invoice'))}</h1><span>${escapeHtml(invoice.invoiceNumber)}</span><div style="margin-top:8px"><span class="status">${escapeHtml(tr(invoice.status))}</span></div></div></div>
    <div class="meta">
      <div class="box"><h3>${escapeHtml(tr('From'))}</h3><p><strong>${escapeHtml(branding.businessName)}</strong></p><p>${escapeHtml(branding.address)}</p><p>${escapeHtml(branding.phone)}</p></div>
      <div class="box"><h3>${escapeHtml(tr('Bill to'))}</h3><p><strong>${escapeHtml(invoice.customerName)}</strong></p><p>${escapeHtml(invoice.customerPhone || '')}</p><p>${escapeHtml(tr('Issued'))}: ${escapeHtml(new Date(invoice.createdAt).toLocaleDateString(locale))}</p><p>${escapeHtml(tr('Due'))}: ${escapeHtml(invoice.dueDate ? new Date(`${invoice.dueDate}T00:00:00`).toLocaleDateString(locale) : tr('On receipt'))}</p></div>
    </div>
    <table class="table"><thead><tr><th>${escapeHtml(tr('Description'))}</th><th>${escapeHtml(tr('Qty'))}</th><th class="right">${escapeHtml(tr('Unit price'))}</th><th class="right">${escapeHtml(tr('Amount'))}</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="totals"><div class="total-row"><span>${escapeHtml(tr('Subtotal'))}</span><span>${escapeHtml(money(invoice.subtotal))}</span></div><div class="total-row grand"><span>${escapeHtml(tr('Total'))}</span><span>${escapeHtml(money(invoice.total))}</span></div></div>
    ${invoice.note ? `<div class="box" style="margin-top:24px"><h3>${escapeHtml(tr('Note'))}</h3><p>${escapeHtml(invoice.note)}</p></div>` : ''}
    <div class="foot"><span>${escapeHtml(tr('Thank you for your business.'))}</span><span>${escapeHtml(tr('Generated with OjaFlow'))}</span></div>
  </main>`;
  return shell(`${invoice.invoiceNumber} - ${branding.businessName}`, content, language);
}

function openDocument(html: string) {
  const popup = window.open('', '_blank');
  if (!popup) {
    throw new Error(
      'Your browser blocked the document window. Allow pop-ups for OjaFlow and try again.'
    );
  }
  popup.opener = null;
  popup.document.open();
  popup.document.write(html);
  popup.document.close();
}

function downloadHtml(filename: string, html: string) {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function printReceipt(
  business: BusinessProfile,
  sale: Sale,
  language: LanguagePreference = 'en'
) {
  const branding = resolveDocumentBranding(business, sale.brandingSnapshot);
  const inlineLogo = await resolveInlineLogoDataUrl(branding.logoUrl);
  openDocument(receiptHtml(business, sale, language, inlineLogo));
}

export async function downloadReceipt(
  business: BusinessProfile,
  sale: Sale,
  language: LanguagePreference = 'en'
) {
  const branding = resolveDocumentBranding(business, sale.brandingSnapshot);
  const inlineLogo = await resolveInlineLogoDataUrl(branding.logoUrl);
  downloadHtml(
    `receipt-${sale.id.slice(0, 8)}.html`,
    receiptHtml(business, sale, language, inlineLogo)
  );
}

export async function printInvoice(
  business: BusinessProfile,
  invoice: Invoice,
  language: LanguagePreference = 'en'
) {
  const branding = resolveDocumentBranding(business, invoice.brandingSnapshot);
  const inlineLogo = await resolveInlineLogoDataUrl(branding.logoUrl);
  openDocument(invoiceHtml(business, invoice, language, inlineLogo));
}

export async function downloadInvoice(
  business: BusinessProfile,
  invoice: Invoice,
  language: LanguagePreference = 'en'
) {
  const branding = resolveDocumentBranding(business, invoice.brandingSnapshot);
  const inlineLogo = await resolveInlineLogoDataUrl(branding.logoUrl);
  downloadHtml(
    `${invoice.invoiceNumber}.html`,
    invoiceHtml(business, invoice, language, inlineLogo)
  );
}

export function formatSaleWhatsAppReceipt(
  business: BusinessProfile,
  sale: Sale,
  language: LanguagePreference = 'en'
): string {
  const locale = localeForLanguage(language);
  const branding = resolveDocumentBranding(business, sale.brandingSnapshot);
  const receiptNo = `RCPT-${sale.id.slice(0, 8).toUpperCase()}`;
  const dateStr = new Date(sale.createdAt).toLocaleString(locale, {
    dateStyle: 'medium',
    timeStyle: 'short'
  });
  const customerName = sale.customer?.trim() || t(language, 'Walk-in customer');

  const lines = [
    `🧾 *SALES RECEIPT — ${branding.businessName.toUpperCase()}*`,
    ...(branding.phone ? [`Tel: ${branding.phone}`] : []),
    `Receipt No: *${receiptNo}*`,
    `Date: ${dateStr}`,
    `Customer: ${customerName}`,
    `────────────────────`,
    `• *${sale.itemName}*`,
    `  Qty: ${sale.quantity} × ${money(sale.unitPrice)}`,
    `  Amount: *${money(sale.total)}*`,
    `────────────────────`,
    `*TOTAL PAID: ${money(sale.total)}*`,
    `Payment Method: ${sale.paymentMethod}`,
    ``,
    `Thank you for patronizing *${branding.businessName}*!`,
    `_Generated with OjaFlow_`
  ];

  return lines.join('\n');
}

export function saleWhatsAppUrl(
  business: BusinessProfile,
  sale: Sale,
  customerPhone?: string,
  language: LanguagePreference = 'en'
): string {
  const message = formatSaleWhatsAppReceipt(business, sale, language);
  if (customerPhone && customerPhone.trim()) {
    return whatsappUrl(customerPhone, message);
  }
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function formatInvoiceWhatsAppText(
  invoice: Invoice,
  business: BusinessProfile,
  language: LanguagePreference = 'en'
): string {
  const locale = localeForLanguage(language);
  const branding = resolveDocumentBranding(business, invoice.brandingSnapshot);
  const issuedDate = new Date(invoice.createdAt).toLocaleDateString(locale);
  const dueDate = invoice.dueDate
    ? new Date(`${invoice.dueDate}T00:00:00`).toLocaleDateString(locale)
    : t(language, 'On receipt');

  const itemLines = invoice.items.map(
    item =>
      `• *${item.description}*\n  Qty: ${item.quantity} × ${money(
        item.unitPrice
      )} = *${money(item.quantity * item.unitPrice)}*`
  );

  const lines = [
    `📄 *INVOICE — ${branding.businessName.toUpperCase()}*`,
    ...(branding.phone ? [`Tel: ${branding.phone}`] : []),
    `Invoice No: *${invoice.invoiceNumber}*`,
    `Customer: ${invoice.customerName}`,
    `Date: ${issuedDate}`,
    `Due: ${dueDate}`,
    `────────────────────`,
    ...itemLines,
    `────────────────────`,
    `*TOTAL DUE: ${money(invoice.total)}*`,
    ...(invoice.note ? [``, `Note: ${invoice.note}`] : []),
    ``,
    `Thank you for doing business with *${branding.businessName}*!`,
    `_Generated with OjaFlow_`
  ];

  return lines.join('\n');
}

export function invoiceWhatsAppUrl(
  invoice: Invoice,
  business: BusinessProfile,
  language: LanguagePreference = 'en'
) {
  const message = formatInvoiceWhatsAppText(invoice, business, language);
  if (invoice.customerPhone && invoice.customerPhone.trim()) {
    return whatsappUrl(invoice.customerPhone, message);
  }
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
