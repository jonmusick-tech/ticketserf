/** Published Bubblegum v2 figures used by the artist-desk estimator. Re-check before budgeting. */

export const BUBBLEGUM_CREATE_FEE_SOL = 0.00009;
export const BUBBLEGUM_TRANSFER_FEE_SOL = 0.000006;
export const SOLANA_SIGNATURE_FEE_SOL = 0.000005;

export const TREE_OPTIONS = [
  { capacity: 16_384, depth: 14, canopy: 8, buffer: 64, treeSol: 0.3358 },
  { capacity: 65_536, depth: 16, canopy: 10, buffer: 64, treeSol: 0.7069 },
  { capacity: 131_072, depth: 17, canopy: 11, buffer: 64, treeSol: 1.42 },
  { capacity: 262_144, depth: 18, canopy: 12, buffer: 64, treeSol: 2.1042 },
  { capacity: 1_048_576, depth: 20, canopy: 13, buffer: 1024, treeSol: 8.5012 },
];

export function treeForCapacity(seatCount) {
  const needed = Math.max(1, seatCount);
  return TREE_OPTIONS.find((tree) => tree.capacity >= needed) || TREE_OPTIONS[TREE_OPTIONS.length - 1];
}

export function mintCostEstimate(seatCount) {
  const tree = treeForCapacity(seatCount);
  const perTicketSol = BUBBLEGUM_CREATE_FEE_SOL + SOLANA_SIGNATURE_FEE_SOL;
  return {
    seatCount,
    tree,
    treeRentSol: tree.treeSol,
    perTicketSol,
    createFeeSol: BUBBLEGUM_CREATE_FEE_SOL,
    networkFeeSol: SOLANA_SIGNATURE_FEE_SOL,
    allTicketsSol: perTicketSol * seatCount,
    setupSol: tree.treeSol,
    ifSoldOutSol: tree.treeSol + perTicketSol * seatCount,
  };
}
