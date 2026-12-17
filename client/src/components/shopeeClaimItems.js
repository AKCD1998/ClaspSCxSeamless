export function getClaimItems(claim) {
  return claim.claimItems?.length ? claim.claimItems
    : [{ orderedItem: claim.orderedItem || { name: claim.product }, sentItem: claim.sentItem || null }];
}
