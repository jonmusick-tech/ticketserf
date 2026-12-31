export const BUBBLEGUM_CREATE_FEE_SOL: number;
export const BUBBLEGUM_TRANSFER_FEE_SOL: number;
export const SOLANA_SIGNATURE_FEE_SOL: number;
export function mintCostEstimate(seatCount: number): {
  seatCount: number;
  tree: { capacity: number; depth: number; canopy: number; buffer: number; treeSol: number };
  treeRentSol: number;
  perTicketSol: number;
  createFeeSol: number;
  networkFeeSol: number;
  allTicketsSol: number;
  setupSol: number;
  ifSoldOutSol: number;
};
