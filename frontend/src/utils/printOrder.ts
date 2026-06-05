// frontend/src/utils/printOrder.ts
import { ProductionOrder, SalesOrder, WorkOrder } from '../api/endpoints';
import { printHeader, printFooter } from './brand';

const STYLES = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 12px; color: #111; background: #fff; padding: 32px; }
  .doc-type { font-size: 13px; color: #555; margin-top: 4px; }
  .doc-number { font-size: 18px; font-weight: 700; text-align: right; }
  .doc-date { font-size: 11px; color: #666; text-align: right; margin-top: 4px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 20px; }
  .meta-box { border: 1px solid #ddd; padding: 10px 14px; border-radius: 4px; }
  .meta-label { font-size: 10px; text-transform: uppercase; color: #888; letter-spacing: 0.5px; margin-bottom: 6px; }
  .meta-value { font-size: 13px; font-weight: 600; }
  .meta-sub { font-size: 11px; color: #666; margin-top: 2px; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 600; text-transform: uppercase; }
  .badge-gray { background: #eee; color: #555; }
  .badge-blue { background: #dbeafe; color: #1d4ed8; }
  .badge-green { background: #dcfce7; color: #15803d; }
  .badge-orange { background: #ffedd5; color: #c2410c; }
  .badge-red { background: #fee2e2; color: #b91c1c; }
  .badge-yellow { background: #fef9c3; color: #a16207; }
  .section-title { font-size: 11px; text-transform: uppercase; color: #888; letter-spacing: 0.5px; font-weight: 600; margin: 20px 0 8px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
  th { background: #f4f4f4; text-align: left; padding: 7px 10px; font-size: 11px; text-transform: uppercase; color: #555; letter-spacing: 0.4px; border-bottom: 1px solid #ddd; }
  td { padding: 7px 10px; border-bottom: 1px solid #eee; font-size: 12px; vertical-align: top; }
  tr:last-child td { border-bottom: none; }
  .ta-right { text-align: right; }
  .fw-bold { font-weight: 700; }
  .totals { margin-left: auto; width: 260px; margin-top: 8px; }
  .totals-row { display: flex; justify-content: space-between; padding: 4px 0; font-size: 12px; }
  .totals-row.grand { border-top: 2px solid #222; margin-top: 4px; padding-top: 8px; font-size: 14px; font-weight: 700; }
  .notes-box { background: #fafafa; border: 1px solid #e5e5e5; border-radius: 4px; padding: 10px 14px; font-size: 12px; color: #444; margin-bottom: 20px; }
  .signatures { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 24px; margin-top: 40px; }
  .sig-line { border-top: 1px solid #888; padding-top: 6px; font-size: 11px; color: #555; }
  .footer { margin-top: 32px; border-top: 1px solid #ddd; padding-top: 10px; font-size: 10px; color: #aaa; text-align: center; }
  @media print {
    body { padding: 16px; }
    @page { margin: 15mm; size: A4; }
  }
`;

function statusBadge(status: string): string {
  const map: Record<string, string> = {
    draft: 'gray', confirmed: 'blue', shipped: 'orange', completed: 'green', cancelled: 'red',
    pending: 'yellow', approved: 'green', partial_approved: 'blue', denied: 'red',
    in_progress: 'orange', active: 'green',
  };
  const cls = map[status] ?? 'gray';
  return `<span class="badge badge-${cls}">${status.replace('_', ' ')}</span>`;
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function openPrint(html: string) {
  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) return;
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Print</title><style>${STYLES}</style></head><body>${html}</body></html>`);
  win.document.close();
  win.onload = () => { win.focus(); win.print(); };
}

export function printProductionOrder(po: ProductionOrder) {
  const lines = po.lines.map((l, i) => `
    <tr>
      <td>${i + 1}</td>
      <td class="fw-bold">${l.component_name}</td>
      <td>${l.component_sku || '—'}</td>
      <td class="ta-right">${Number(l.quantity_required)}</td>
      <td class="ta-right">${Number(po.quantity_approved || po.quantity_requested)}</td>
      <td class="ta-right fw-bold">${+(Number(l.quantity_required) * Number(po.quantity_approved || po.quantity_requested)).toFixed(3)}</td>
      <td class="ta-right">${Number(l.quantity_consumed) > 0 ? Number(l.quantity_consumed).toFixed(3) : '—'}</td>
    </tr>`).join('');

  const html = `
    ${printHeader('Production Order', po.order_number, 'Date: ' + fmtDate(po.created_at), statusBadge(po.status))}

    <div class="meta">
      <div class="meta-box">
        <div class="meta-label">Product to Produce</div>
        <div class="meta-value">${po.product_name || '—'}</div>
        <div class="meta-sub">${po.product_sku || ''}</div>
      </div>
      <div class="meta-box">
        <div class="meta-label">Quantity</div>
        <div class="meta-value">Requested: ${Number(po.quantity_requested)}</div>
        <div class="meta-sub">Approved: ${po.quantity_approved != null ? Number(po.quantity_approved) : '—'} &nbsp;|&nbsp; Produced: ${Number(po.quantity_produced)}</div>
      </div>
      <div class="meta-box">
        <div class="meta-label">Requested By</div>
        <div class="meta-value">${po.requested_by_name || '—'}</div>
      </div>
      <div class="meta-box">
        <div class="meta-label">Approved By</div>
        <div class="meta-value">${po.approved_by_name || '—'}</div>
        ${po.work_order_number ? `<div class="meta-sub">Work Order: ${po.work_order_number}</div>` : ''}
      </div>
    </div>

    ${po.notes ? `<div class="notes-box"><strong>Notes:</strong> ${po.notes}</div>` : ''}
    ${po.approval_notes ? `<div class="notes-box"><strong>Approval Notes:</strong> ${po.approval_notes}</div>` : ''}

    <div class="section-title">Components Required</div>
    ${po.lines.length === 0 ? '<p style="color:#888;font-size:12px">No component lines defined.</p>' : `
    <table>
      <thead>
        <tr>
          <th>#</th><th>Component</th><th>SKU</th>
          <th class="ta-right">Per Unit</th>
          <th class="ta-right">Units to Produce</th>
          <th class="ta-right">Total Required</th>
          <th class="ta-right">Consumed</th>
        </tr>
      </thead>
      <tbody>${lines}</tbody>
    </table>`}

    <div class="signatures">
      <div class="sig-line">Requested By</div>
      <div class="sig-line">Approved By (TO)</div>
      <div class="sig-line">Executed By (Production)</div>
    </div>
    ${printFooter()}`;

  openPrint(html);
}

export function printSalesOrder(so: SalesOrder) {
  const lines = so.lines.map((l, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${l.product_sku || '—'}</td>
      <td class="fw-bold">${l.product_name || '—'}</td>
      <td class="ta-right">${Number(l.quantity)}</td>
      <td class="ta-right">$${Number(l.unit_price).toFixed(2)}</td>
      <td class="ta-right">${Number(l.discount) > 0 ? Number(l.discount) + '%' : '—'}</td>
      <td class="ta-right fw-bold">$${Number(l.line_total).toFixed(2)}</td>
    </tr>`).join('');

  const html = `
    ${printHeader('Sales Order', so.order_number, 'Date: ' + fmtDate(so.created_at), statusBadge(so.status))}

    <div class="meta">
      <div class="meta-box">
        <div class="meta-label">Customer</div>
        <div class="meta-value">${so.customer_name}</div>
        ${so.customer_email ? `<div class="meta-sub">${so.customer_email}</div>` : ''}
      </div>
      <div class="meta-box">
        <div class="meta-label">Order Total</div>
        <div class="meta-value" style="font-size:18px">$${Number(so.total_amount).toFixed(2)}</div>
      </div>
    </div>

    ${so.notes ? `<div class="notes-box"><strong>Notes:</strong> ${so.notes}</div>` : ''}

    <div class="section-title">Order Lines</div>
    <table>
      <thead>
        <tr>
          <th>#</th><th>SKU</th><th>Product</th>
          <th class="ta-right">Qty</th>
          <th class="ta-right">Unit Price</th>
          <th class="ta-right">Discount</th>
          <th class="ta-right">Line Total</th>
        </tr>
      </thead>
      <tbody>${lines}</tbody>
    </table>

    <div class="totals">
      <div class="totals-row grand"><span>Total</span><span>$${Number(so.total_amount).toFixed(2)}</span></div>
    </div>

    <div class="signatures" style="margin-top:48px">
      <div class="sig-line">Prepared By</div>
      <div class="sig-line">Customer Signature</div>
      <div class="sig-line">Authorized By</div>
    </div>
    ${printFooter()}`;

  openPrint(html);
}

export function printWorkOrder(wo: WorkOrder) {
  const lines = wo.lines.map((l, i) => {
    const delivPct = l.quantity_requested > 0 ? (l.quantity_delivered / l.quantity_requested) * 100 : 0;
    const delivStatus = delivPct >= 100 ? 'Complete' : delivPct > 0 ? 'Partial' : 'Pending';
    return `
    <tr>
      <td>${i + 1}</td>
      <td>${l.product_sku || '—'}</td>
      <td class="fw-bold">${l.product_name || '—'}</td>
      <td class="ta-right">${Number(l.quantity_requested)}</td>
      <td class="ta-right">$${Number(l.unit_price).toFixed(2)}</td>
      <td class="ta-right fw-bold">$${(Number(l.quantity_requested) * Number(l.unit_price)).toFixed(2)}</td>
      <td class="ta-right">${Number(l.quantity_delivered)} / ${Number(l.quantity_requested)}</td>
      <td>${delivStatus}</td>
    </tr>`;
  }).join('');

  const lineSubtotal = wo.lines.reduce((s, l) => s + Number(l.quantity_requested) * Number(l.unit_price), 0);
  const grandTotal = lineSubtotal + Number(wo.overhead_cost);

  const html = `
    ${printHeader('Work Order', wo.work_order_number, 'Date: ' + fmtDate(wo.created_at), statusBadge(wo.status))}

    <div class="meta">
      ${wo.project_name ? `
      <div class="meta-box">
        <div class="meta-label">Project</div>
        <div class="meta-value">${wo.project_name}</div>
      </div>` : ''}
      ${wo.client_name ? `
      <div class="meta-box">
        <div class="meta-label">Client</div>
        <div class="meta-value">${wo.client_name}</div>
      </div>` : ''}
      <div class="meta-box">
        <div class="meta-label">Overhead Cost</div>
        <div class="meta-value">$${Number(wo.overhead_cost).toFixed(2)}</div>
      </div>
      <div class="meta-box">
        <div class="meta-label">Grand Total</div>
        <div class="meta-value" style="font-size:18px">$${grandTotal.toFixed(2)}</div>
      </div>
    </div>

    ${wo.notes ? `<div class="notes-box"><strong>Notes:</strong> ${wo.notes}</div>` : ''}

    <div class="section-title">Product Lines</div>
    <table>
      <thead>
        <tr>
          <th>#</th><th>SKU</th><th>Product</th>
          <th class="ta-right">Qty</th>
          <th class="ta-right">Unit Price</th>
          <th class="ta-right">Line Total</th>
          <th class="ta-right">Delivered</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>${lines}</tbody>
    </table>

    <div class="totals">
      <div class="totals-row"><span>Products Subtotal</span><span>$${lineSubtotal.toFixed(2)}</span></div>
      <div class="totals-row"><span>Overhead</span><span>$${Number(wo.overhead_cost).toFixed(2)}</span></div>
      <div class="totals-row grand"><span>Grand Total</span><span>$${grandTotal.toFixed(2)}</span></div>
    </div>

    <div class="signatures" style="margin-top:48px">
      <div class="sig-line">Prepared By (TO)</div>
      <div class="sig-line">Client Acknowledgement</div>
      <div class="sig-line">Delivery Confirmed By</div>
    </div>
    ${printFooter()}`;

  openPrint(html);
}
