export function matchesShopeeClaimSearch(item, search, customerCaseIds) {
  if (!search || customerCaseIds?.has(item.id)) return true;
  return [item.id, item.product, item.orderRef, item.kind, item.summary, ...[item.orderedItem, item.sentItem].flatMap((product) =>
    product ? [product.name, product.companyCode, product.barcode, product.packaging] : [],
  )].some((value) => value?.toLocaleLowerCase('th').includes(search));
}
