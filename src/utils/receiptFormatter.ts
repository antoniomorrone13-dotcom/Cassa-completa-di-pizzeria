import type { OrderReceipt } from '../types/pizzeria';
import {
  BRAND_ADDRESS,
  BRAND_NAME,
  BRAND_PHONE,
  formatEuro,
} from '../data/menuData';
import {
  generateOrderBarcodeSvgMarkup,
  getOrderBarcodeDisplayText,
  getOrderBarcodeValue,
} from '../components/OrderBarcode';
import { buildLoyaltyQrSvgMarkup } from '../components/LoyaltyQrBlock';
import {
  LOYALTY_THRESHOLD_EUR,
  buildLoyaltyRedeemUrl,
  calculateLoyaltyPoints,
} from '../services/loyaltyQrService';

export function formatReceiptPlainText(receipt: OrderReceipt): string {
  const lines: string[] = [
    BRAND_NAME.toUpperCase(),
    BRAND_ADDRESS,
    `Tel / WhatsApp: ${BRAND_PHONE}`,
    '--------------------------------',
    `COMANDA #${receipt.orderNumber}  (${receipt.timestamp})`,
    ...(receipt.status === 'completata' ? ['Stato: COMPLETATA'] : []),
    ...(receipt.stationContext
      ? [
          `REPARTO: ${
            receipt.stationContext.station === 'pizzeria' ? 'PIZZERIA' : 'FRIGGITRICE'
          }`,
        ]
      : []),
    `Servizio: ${
      receipt.deliveryMode === 'tavolo'
        ? receipt.tableNumber
          ? `TAVOLO N. ${receipt.tableNumber}`
          : 'TAVOLO'
        : 'ASPORTO'
    }`,
  ];

  if (receipt.pickupDate || receipt.pickupTime) {
    const when = [
      receipt.pickupDate,
      receipt.pickupTime
        ? receipt.pickupTime.toUpperCase() === 'SUBITO'
          ? 'SUBITO'
          : `ore ${receipt.pickupTime}`
        : null,
    ]
      .filter(Boolean)
      .join(' · ');
    lines.push(`RITIRO: ${when}`);
  }
  if (receipt.customerName) {
    lines.push(`Cliente: ${receipt.customerName}`);
  }
  if (receipt.customerPhone) {
    lines.push(`Telefono: ${receipt.customerPhone}`);
  }
  if (receipt.customerAddress) {
    lines.push(`Indirizzo: ${receipt.customerAddress}`);
  }

  lines.push('--------------------------------');

  for (const item of receipt.items) {
    const lineTotal = formatEuro(item.unitPrice * item.quantity);
    const title = item.variantLabel
      ? `${item.menuItem.name} (${item.variantLabel})`
      : item.menuItem.name;
    lines.push(`${item.quantity}x ${title}  ${lineTotal}`);
    if (item.dough) {
      lines.push(`   - ${item.dough.name}`);
    }
    if (item.removedIngredients && item.removedIngredients.length > 0) {
      lines.push(`   *** SENZA: ${item.removedIngredients.join(', ').toUpperCase()} ***`);
    }
    if (item.extras.length > 0) {
      lines.push(`   + AGGIUNTE: ${item.extras.map((e) => e.name.toUpperCase()).join(', ')}`);
    }
    if (item.itemNote) {
      lines.push(`   - Nota: ${item.itemNote}`);
    }
  }

  lines.push('--------------------------------');
  if (receipt.stationContext) {
    lines.push(`Totale reparto: ${formatEuro(receipt.stationContext.stationTotal)}`);
    if (receipt.stationContext.hasOtherStationItems) {
      lines.push(`Totale comanda completa: ${formatEuro(receipt.total)}`);
    }
  } else {
    lines.push(`Subtotale: ${formatEuro(receipt.subtotal)}`);
    if (receipt.deliveryFee > 0) {
      lines.push(`Consegna:  ${formatEuro(receipt.deliveryFee)}`);
    }
    lines.push(`TOTALE:    ${formatEuro(receipt.total)}`);
  }

  if (receipt.kitchenNotes) {
    lines.push('--------------------------------');
    lines.push(`NOTE CUCINA: ${receipt.kitchenNotes}`);
  }

  const effectiveBarcodeTotal = receipt.stationContext
    ? receipt.stationContext.stationTotal
    : receipt.total;
  const effectiveBarcodeSubtotal = receipt.stationContext
    ? receipt.stationContext.stationTotal
    : receipt.subtotal;

  lines.push('--------------------------------');
  lines.push(
    `Codice a barre: ${getOrderBarcodeDisplayText(
      receipt.orderNumber,
      effectiveBarcodeTotal,
      effectiveBarcodeSubtotal
    )}`
  );
  const loyaltyPoints =
    receipt.status !== 'annullata' &&
    receipt.loyaltyQrToken &&
    receipt.total >= LOYALTY_THRESHOLD_EUR
      ? calculateLoyaltyPoints(receipt.total)
      : 0;
  if (loyaltyPoints > 0 && receipt.loyaltyQrToken) {
    lines.push('--------------------------------');
    lines.push(
      `RACCOLTA PUNTI: +${loyaltyPoints} ${loyaltyPoints === 1 ? 'PUNTO' : 'PUNTI'} (1 pt / 20 EUR · uso singolo)`
    );
    lines.push(`QR Punti: ${buildLoyaltyRedeemUrl(receipt.loyaltyQrToken)}`);
  }
  return lines.join('\n');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPrintableReceiptHtml(receipt: OrderReceipt): string {
  const itemsHtml = receipt.items
    .map((item) => {
      const removedText =
        item.removedIngredients && item.removedIngredients.length > 0
          ? `<div class="removed">SENZA: ${escapeHtml(
              item.removedIngredients.join(', ').toUpperCase()
            )}</div>`
          : '';
      const extrasText =
        item.extras.length > 0
          ? `<div class="extras">+ AGGIUNTE: ${escapeHtml(
              item.extras.map((e) => e.name.toUpperCase()).join(', ')
            )}</div>`
          : '';
      const doughText = item.dough
        ? `<div class="sub">${escapeHtml(item.dough.name)}</div>`
        : '';
      const noteText = item.itemNote
        ? `<div class="sub italic">Nota: ${escapeHtml(item.itemNote)}</div>`
        : '';

      const title = item.variantLabel
        ? `${item.menuItem.name} (${item.variantLabel})`
        : item.menuItem.name;

      return `
        <div class="row">
          <div>
            <div><strong>${item.quantity}&times; ${escapeHtml(title)}</strong></div>
            ${doughText}
            ${removedText}
            ${extrasText}
            ${noteText}
          </div>
          <div class="price">${escapeHtml(formatEuro(item.unitPrice * item.quantity))}</div>
        </div>
      `;
    })
    .join('');

  const htmlLoyaltyPoints =
    receipt.status !== 'annullata' &&
    receipt.loyaltyQrToken &&
    receipt.total >= LOYALTY_THRESHOLD_EUR
      ? calculateLoyaltyPoints(receipt.total)
      : 0;
  const loyaltyUrl =
    htmlLoyaltyPoints > 0 && receipt.loyaltyQrToken
      ? buildLoyaltyRedeemUrl(receipt.loyaltyQrToken)
      : '';
  const isLoyaltyHttpUrl = /^https?:\/\//i.test(loyaltyUrl);
  let loyaltyHost = '';
  if (isLoyaltyHttpUrl) {
    try {
      loyaltyHost = new URL(loyaltyUrl).host;
    } catch {
      loyaltyHost = '';
    }
  }
  const loyaltySectionHtml =
    htmlLoyaltyPoints > 0 && receipt.loyaltyQrToken
      ? `<div class="divider"></div>
  <div class="center" style="margin-top: 6px;">
    <div style="font-size:11px;font-weight:bold;margin-bottom:4px;">RACCOLTA PUNTI &middot; +${htmlLoyaltyPoints} ${htmlLoyaltyPoints === 1 ? 'PUNTO' : 'PUNTI'}</div>
    <div style="display:inline-block;padding:6px;border:1px solid #000;background:#fff;">
      ${
        isLoyaltyHttpUrl
          ? `<a href="${escapeHtml(loyaltyUrl)}" target="_blank" rel="noopener noreferrer" style="display:block;">${buildLoyaltyQrSvgMarkup(loyaltyUrl, 148)}</a>`
          : buildLoyaltyQrSvgMarkup(loyaltyUrl, 148)
      }
    </div>
    <div style="font-size:10px;margin-top:4px;">1 punto ogni 20&euro; di spesa &middot; QR valido 1 sola volta</div>
    ${loyaltyHost ? `<div style="font-size:10px;font-weight:bold;">${escapeHtml(loyaltyHost)}</div>` : ''}
    <div style="font-size:9px;word-break:break-all;">${escapeHtml(receipt.loyaltyQrToken)}</div>
  </div>`
      : '';

  return `<!doctype html>
<html lang="it">
<head>
  <meta charset="UTF-8" />
  <title>Comanda #${escapeHtml(receipt.orderNumber)} - ${escapeHtml(BRAND_NAME)}</title>
  <style>
    @page { margin: 4mm; }
    body {
      font-family: "Courier New", Courier, monospace;
      width: 72mm;
      margin: 0 auto;
      padding: 8px;
      color: #000;
      font-size: 12px;
      line-height: 1.4;
    }
    .center { text-align: center; }
    .divider { border-top: 1px dashed #000; margin: 8px 0; }
    .row { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
    .sub { font-size: 11px; padding-left: 10px; }
    .removed {
      font-size: 12px;
      font-weight: bold;
      padding: 2px 4px;
      margin: 3px 0 3px 8px;
      border: 1px solid #000;
      display: inline-block;
    }
    .extras {
      font-size: 12px;
      font-weight: bold;
      text-transform: uppercase;
      padding-left: 8px;
      margin: 3px 0;
    }
    .italic { font-style: italic; }
    .price { white-space: nowrap; font-weight: bold; }
    .total { font-size: 14px; font-weight: bold; }
    .btn-bar { margin-top: 14px; text-align: center; }
    @media print { .btn-bar { display: none; } }
  </style>
</head>
<body>
  <div class="center">
    <div><strong>${escapeHtml(BRAND_NAME)}</strong></div>
    <div>${escapeHtml(BRAND_ADDRESS)}</div>
    <div>Tel / WhatsApp: ${escapeHtml(BRAND_PHONE)}</div>
  </div>
  <div class="divider"></div>
  <div><strong>COMANDA #${escapeHtml(receipt.orderNumber)}</strong> &middot; ${escapeHtml(receipt.timestamp)}</div>
  ${receipt.status === 'completata' ? '<div><strong>STATO: COMPLETATA</strong></div>' : ''}
  ${
    receipt.stationContext
      ? `<div><strong>REPARTO: ${
          receipt.stationContext.station === 'pizzeria' ? 'PIZZERIA' : 'FRIGGITRICE'
        }</strong></div>`
      : ''
  }
  <div>Servizio: <strong>${
    receipt.deliveryMode === 'tavolo'
      ? receipt.tableNumber
        ? `Tavolo n. ${receipt.tableNumber}`
        : 'Tavolo'
      : 'Asporto'
  }</strong></div>
  ${
    receipt.pickupDate || receipt.pickupTime
      ? `<div><strong>RITIRO: ${escapeHtml(
          [
            receipt.pickupDate,
            receipt.pickupTime
              ? receipt.pickupTime.toUpperCase() === 'SUBITO'
                ? 'SUBITO'
                : `ore ${receipt.pickupTime}`
              : null,
          ]
            .filter(Boolean)
            .join(' · ')
        )}</strong></div>`
      : ''
  }
  ${receipt.customerName ? `<div>Cliente: ${escapeHtml(receipt.customerName)}</div>` : ''}
  ${receipt.customerPhone ? `<div>Tel: ${escapeHtml(receipt.customerPhone)}</div>` : ''}
  ${receipt.customerAddress ? `<div>Indirizzo: ${escapeHtml(receipt.customerAddress)}</div>` : ''}
  <div class="divider"></div>
  ${itemsHtml}
  <div class="divider"></div>
  ${
    receipt.stationContext
      ? `<div class="row total"><span>TOTALE REPARTO</span><span>${escapeHtml(formatEuro(receipt.stationContext.stationTotal))}</span></div>${
          receipt.stationContext.hasOtherStationItems
            ? `<div class="row"><span>Totale comanda completa</span><span>${escapeHtml(formatEuro(receipt.total))}</span></div>`
            : ''
        }`
      : `<div class="row"><span>Subtotale</span><span>${escapeHtml(formatEuro(receipt.subtotal))}</span></div>${
          receipt.deliveryFee > 0
            ? `<div class="row"><span>Consegna</span><span>${escapeHtml(formatEuro(receipt.deliveryFee))}</span></div>`
            : ''
        }<div class="row total"><span>TOTALE</span><span>${escapeHtml(formatEuro(receipt.total))}</span></div>`
  }
  ${
    receipt.kitchenNotes
      ? `<div class="divider"></div><div><strong>NOTE CUCINA:</strong> ${escapeHtml(receipt.kitchenNotes)}</div>`
      : ''
  }
  <div class="divider"></div>
  <div class="center" style="margin-top: 8px;">
    ${generateOrderBarcodeSvgMarkup(
      getOrderBarcodeValue(
        receipt.orderNumber,
        receipt.stationContext ? receipt.stationContext.stationTotal : receipt.total,
        receipt.stationContext ? receipt.stationContext.stationTotal : receipt.subtotal
      ),
      getOrderBarcodeDisplayText(
        receipt.orderNumber,
        receipt.stationContext ? receipt.stationContext.stationTotal : receipt.total,
        receipt.stationContext ? receipt.stationContext.stationTotal : receipt.subtotal
      )
    )}
  </div>
  ${loyaltySectionHtml}
  <div class="btn-bar">
    <button onclick="window.print()" style="padding:8px 16px;font-size:13px;cursor:pointer;">Stampa Ricevuta</button>
  </div>
  <script>
    window.addEventListener('load', function() {
      try { window.print(); } catch (e) {}
    });
  </script>
</body>
</html>`;
}
