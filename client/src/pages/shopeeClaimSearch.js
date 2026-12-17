import { getClaimItems } from '../components/shopeeClaimItems.js';

export function matchesShopeeClaimSearch(item, search, customerCaseIds) {
  if (!search || customerCaseIds?.has(item.id)) return true;
  const products = getClaimItems(item).flatMap(({ orderedItem, sentItem }) => [orderedItem, sentItem]);
  return [item.id, item.product, item.orderRef, item.kind, item.summary, ...products.flatMap((product) =>
    product ? [product.name, product.companyCode, product.barcode, product.packaging, product.orderLine?.option, product.orderLine?.skuReference] : [],
  )].some((value) => value?.toLocaleLowerCase('th').includes(search));
}
