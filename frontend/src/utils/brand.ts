// frontend/src/utils/brand.ts
export const BRAND = {
  name:      'FRIGO ARABIA',
  nameAr:    'فريجو العربيه',
  nameArBlue: 'فريجو',
  nameArRed:  'العربيه',
  blue:   '#0033A0',
  red:    '#CC2222',
  logo:   '/logo.png',
};

/** Shared letterhead block used in every printed document. */
export function printHeader(docType: string, docNumber: string, docDate: string, statusBadge = ''): string {
  return `
    <div style="display:flex;justify-content:space-between;align-items:center;
                border-bottom:3px solid ${BRAND.red};padding-bottom:14px;margin-bottom:20px">
      <div>
        <img src="${BRAND.logo}" alt="Frigo Arabia" height="64" style="display:block"
             onerror="this.style.display='none'">
      </div>
      <div style="text-align:right">
        <div style="font-size:13px;text-transform:uppercase;color:#888;letter-spacing:1px">${docType}</div>
        <div style="font-size:20px;font-weight:700;color:${BRAND.blue}">${docNumber}</div>
        <div style="font-size:11px;color:#666;margin-top:2px">${docDate}</div>
        ${statusBadge ? `<div style="margin-top:6px">${statusBadge}</div>` : ''}
      </div>
    </div>`;
}

/** Footer line used in every printed document. */
export function printFooter(): string {
  return `
    <div style="margin-top:32px;border-top:1px solid #ddd;padding-top:10px;
                font-size:10px;color:#aaa;text-align:center">
      Printed ${new Date().toLocaleString()}
    </div>`;
}
