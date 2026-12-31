import * as anchor from "@anchor-lang/core";
import { Program } from "@anchor-lang/core";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram } from "@solana/web3.js";
import { assert } from "chai";
import type { Ticketserf } from "../target/types/ticketserf";

describe("ticketserf", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.Ticketserf as Program<Ticketserf>;

  const treasury = Keypair.generate();
  const payout = Keypair.generate();
  const buyer = Keypair.generate();
  const buyer2 = Keypair.generate();
  const staff = Keypair.generate();
  const eventId = new anchor.BN(7);

  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);
  const [event] = PublicKey.findProgramAddressSync(
    [Buffer.from("event"), provider.wallet.publicKey.toBuffer(), eventId.toArrayLike(Buffer, "le", 8)],
    program.programId,
  );

  function ticketPda(seat: number) {
    const idx = Buffer.alloc(4);
    idx.writeUInt32LE(seat);
    return PublicKey.findProgramAddressSync([Buffer.from("ticket"), event.toBuffer(), idx], program.programId)[0];
  }
  function walletTally(owner: PublicKey) {
    return PublicKey.findProgramAddressSync(
      [Buffer.from("wallet"), event.toBuffer(), owner.toBuffer()],
      program.programId,
    )[0];
  }
  function identityTally(hash: number[]) {
    return PublicKey.findProgramAddressSync(
      [Buffer.from("identity"), event.toBuffer(), Buffer.from(hash)],
      program.programId,
    )[0];
  }
  function gatePda() {
    return PublicKey.findProgramAddressSync(
      [Buffer.from("gate"), event.toBuffer(), staff.publicKey.toBuffer()],
      program.programId,
    )[0];
  }
  function escrowPda() {
    return PublicKey.findProgramAddressSync([Buffer.from("escrow"), event.toBuffer()], program.programId)[0];
  }

  const identity = Array.from({ length: 32 }, (_, i) => i + 1);
  const now = Math.floor(Date.now() / 1000);

  before(async () => {
    for (const kp of [treasury, payout, buyer, buyer2, staff]) {
      const sig = await provider.connection.requestAirdrop(kp.publicKey, 2 * LAMPORTS_PER_SOL);
      await provider.connection.confirmTransaction(sig);
    }
  });

  it("initializes a dust protocol fee", async () => {
    await program.methods
      .initialize(new anchor.BN(5_000))
      .accounts({
        config,
        admin: provider.wallet.publicKey,
        treasury: treasury.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    const cfg = await program.account.config.fetch(config);
    assert.equal(cfg.protocolFeeLamports.toNumber(), 5_000);
  });

  it("creates an event with face-value resale", async () => {
    await program.methods
      .createEvent({
        eventId,
        name: "Night Windows",
        artistName: "The Lantern Hours",
        venueName: "Harborlight Hall",
        startsAt: new anchor.BN(now + 86_400),
        doorsAt: new anchor.BN(now + 80_000),
        facePriceLamports: new anchor.BN(20_000_000),
        maxPerWallet: 2,
        maxPerIdentity: 2,
        resaleMode: 2,
        resaleCapBps: 10_000,
        royaltyBps: 500,
        transferOpensAt: new anchor.BN(now - 10),
        transferClosesAt: new anchor.BN(now + 80_000),
        saleMode: 0,
        seatsTotal: 16,
        cosigner: PublicKey.default,
      })
      .accounts({
        event,
        authority: provider.wallet.publicKey,
        payout: payout.publicKey,
        venuePayout: payout.publicKey,
        promoterPayout: payout.publicKey,
        escrow: escrowPda(),
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    const ev = await program.account.event.fetch(event);
    assert.equal(ev.name, "Night Windows");
    assert.equal(ev.feeBearer, 1);
    assert.equal(ev.cancelFeeBearer, 0);
    assert.equal(ev.artistBps, 8000);
    assert.equal(ev.venueBps, 1500);
    assert.equal(ev.promoterBps, 500);
  });

  it("mints a seat for a paying fan", async () => {
    const seat = 0;
    await program.methods
      .buyWithSol({
        seatIndex: seat,
        seatLabel: "ORCH-A1",
        kind: 0,
        identityHash: identity,
        facePaidLamports: new anchor.BN(20_000_000),
      })
      .accounts({
        config,
        event,
        buyer: buyer.publicKey,
        escrow: escrowPda(),
        treasury: treasury.publicKey,
        ticket: ticketPda(seat),
        walletTally: walletTally(buyer.publicKey),
        identityTally: identityTally(identity),
        systemProgram: SystemProgram.programId,
      })
      .signers([buyer])
      .rpc();
    const ticket = await program.account.ticket.fetch(ticketPda(seat));
    assert.equal(ticket.owner.toBase58(), buyer.publicKey.toBase58());
    assert.equal(ticket.status, 0);
  });

  it("rejects a resale above the face-value cap", async () => {
    try {
      await program.methods
        .listForResale(new anchor.BN(40_000_000))
        .accounts({
          event,
          ticket: ticketPda(0),
          owner: buyer.publicKey,
        })
        .signers([buyer])
        .rpc();
      assert.fail("expected cap rejection");
    } catch (err) {
      assert.include(String(err), "PriceAboveCap");
    }
  });

  it("transfers within the artist rules", async () => {
    await program.methods
      .transferTicket()
      .accounts({
        event,
        ticket: ticketPda(0),
        owner: buyer.publicKey,
        newOwner: buyer2.publicKey,
      })
      .signers([buyer])
      .rpc();
    const ticket = await program.account.ticket.fetch(ticketPda(0));
    assert.equal(ticket.owner.toBase58(), buyer2.publicKey.toBase58());
  });

  it("punches once and rejects a second use", async () => {
    await program.methods
      .assignGate()
      .accounts({
        event,
        authority: provider.wallet.publicKey,
        staff: staff.publicKey,
        gate: gatePda(),
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    await program.methods
      .punch()
      .accounts({
        event,
        ticket: ticketPda(0),
        gate: gatePda(),
        staff: staff.publicKey,
      })
      .signers([staff])
      .rpc();

    const punched = await program.account.ticket.fetch(ticketPda(0));
    assert.equal(punched.status, 4);

    try {
      await program.methods
        .punch()
        .accounts({
          event,
          ticket: ticketPda(0),
          gate: gatePda(),
          staff: staff.publicKey,
        })
        .signers([staff])
        .rpc();
      assert.fail("expected double entry rejection");
    } catch (err) {
      assert.include(String(err), "AlreadyInside");
    }
  });

  async function buySeat(owner: anchor.web3.Keypair, seat: number, label: string, id: number[]) {
    const sig = await provider.connection.requestAirdrop(owner.publicKey, 2 * LAMPORTS_PER_SOL);
    await provider.connection.confirmTransaction(sig);
    await program.methods
      .buyWithSol({
        seatIndex: seat,
        seatLabel: label,
        kind: 0,
        identityHash: id,
        facePaidLamports: new anchor.BN(20_000_000),
      })
      .accounts({
        config,
        event,
        buyer: owner.publicKey,
        escrow: escrowPda(),
        treasury: treasury.publicKey,
        ticket: ticketPda(seat),
        walletTally: walletTally(owner.publicKey),
        identityTally: identityTally(id),
        systemProgram: SystemProgram.programId,
      })
      .signers([owner])
      .rpc();
  }

  function gateAccounts(seat: number) {
    return {
      event,
      ticket: ticketPda(seat),
      gate: gatePda(),
      staff: staff.publicKey,
    };
  }

  it("rejects transfer while inside or out on a pass, then unlocks after the event", async () => {
    const holder = Keypair.generate();
    const other = Keypair.generate();
    await buySeat(holder, 4, "ORCH-A5", Array.from({ length: 32 }, (_, i) => 40 + i));

    await program.methods.punch().accounts(gateAccounts(4)).signers([staff]).rpc();
    try {
      await program.methods
        .transferTicket()
        .accounts({ event, ticket: ticketPda(4), owner: holder.publicKey, newOwner: other.publicKey })
        .signers([holder])
        .rpc();
      assert.fail("expected transfer lock while inside");
    } catch (err) {
      assert.include(String(err), "InsideVenue");
    }

    await program.methods.passOut().accounts(gateAccounts(4)).signers([staff]).rpc();
    const outside = await program.account.ticket.fetch(ticketPda(4));
    assert.equal(outside.status, 5);
    try {
      await program.methods
        .transferTicket()
        .accounts({ event, ticket: ticketPda(4), owner: holder.publicKey, newOwner: other.publicKey })
        .signers([holder])
        .rpc();
      assert.fail("expected transfer lock while out on a pass");
    } catch (err) {
      assert.include(String(err), "InsideVenue");
    }

    await program.methods.reenter(holder.publicKey).accounts(gateAccounts(4)).signers([staff]).rpc();
    const back = await program.account.ticket.fetch(ticketPda(4));
    assert.equal(back.status, 4);
    assert.equal(back.reentryCount, 1);

    const ended = Math.floor(Date.now() / 1000) - 30;
    await program.methods
      .setGateRules({
        endsAt: new anchor.BN(ended),
        graceSecs: new anchor.BN(0),
        doorLockSecs: new anchor.BN(1800),
        reentryMode: 1,
        reentryMax: 0,
        reentryCutoff: new anchor.BN(0),
      })
      .accounts({ event, authority: provider.wallet.publicKey })
      .rpc();

    await program.methods
      .transferTicket()
      .accounts({ event, ticket: ticketPda(4), owner: holder.publicKey, newOwner: other.publicKey })
      .signers([holder])
      .rpc();
    const moved = await program.account.ticket.fetch(ticketPda(4));
    assert.equal(moved.owner.toBase58(), other.publicKey.toBase58());
    assert.equal(moved.status, 0);
  });

  it("allows re-entry for the same wallet and rejects a different wallet", async () => {
    const holder = Keypair.generate();
    const stranger = Keypair.generate();
    await buySeat(holder, 5, "ORCH-A6", Array.from({ length: 32 }, (_, i) => 70 + i));
    await program.methods
      .setGateRules({
        endsAt: new anchor.BN(now + 90_000),
        graceSecs: new anchor.BN(3600),
        doorLockSecs: new anchor.BN(1800),
        reentryMode: 1,
        reentryMax: 0,
        reentryCutoff: new anchor.BN(0),
      })
      .accounts({ event, authority: provider.wallet.publicKey })
      .rpc();

    await program.methods.punch().accounts(gateAccounts(5)).signers([staff]).rpc();
    await program.methods.passOut().accounts(gateAccounts(5)).signers([staff]).rpc();
    try {
      await program.methods.reenter(stranger.publicKey).accounts(gateAccounts(5)).signers([staff]).rpc();
      assert.fail("expected different wallet to fail re-entry");
    } catch (err) {
      assert.include(String(err), "WrongHolder");
    }
    await program.methods.reenter(holder.publicKey).accounts(gateAccounts(5)).signers([staff]).rpc();
    const ticket = await program.account.ticket.fetch(ticketPda(5));
    assert.equal(ticket.status, 4);
    assert.equal(ticket.enteredBy.toBase58(), holder.publicKey.toBase58());
  });

  it("enforces a maximum number of re-entries", async () => {
    const holder = Keypair.generate();
    await buySeat(holder, 6, "ORCH-A7", Array.from({ length: 32 }, (_, i) => 90 + i));
    await program.methods
      .setGateRules({
        endsAt: new anchor.BN(now + 90_000),
        graceSecs: new anchor.BN(3600),
        doorLockSecs: new anchor.BN(1800),
        reentryMode: 2,
        reentryMax: 1,
        reentryCutoff: new anchor.BN(0),
      })
      .accounts({ event, authority: provider.wallet.publicKey })
      .rpc();

    await program.methods.punch().accounts(gateAccounts(6)).signers([staff]).rpc();
    await program.methods.passOut().accounts(gateAccounts(6)).signers([staff]).rpc();
    await program.methods.reenter(holder.publicKey).accounts(gateAccounts(6)).signers([staff]).rpc();
    await program.methods.passOut().accounts(gateAccounts(6)).signers([staff]).rpc();
    try {
      await program.methods.reenter(holder.publicKey).accounts(gateAccounts(6)).signers([staff]).rpc();
      assert.fail("expected re-entry cap");
    } catch (err) {
      assert.include(String(err), "ReentryLimit");
    }
  });

  it("enforces the per-wallet purchase limit", async () => {
    const limited = Keypair.generate();
    const limitedId = Array.from({ length: 32 }, (_, i) => 100 + i);
    const sig = await provider.connection.requestAirdrop(limited.publicKey, 2 * LAMPORTS_PER_SOL);
    await provider.connection.confirmTransaction(sig);

    const buy = async (seat: number, label: string) => {
      await program.methods
        .buyWithSol({
          seatIndex: seat,
          seatLabel: label,
          kind: 0,
          identityHash: limitedId,
          facePaidLamports: new anchor.BN(20_000_000),
        })
        .accounts({
          config,
          event,
          buyer: limited.publicKey,
          escrow: escrowPda(),
          treasury: treasury.publicKey,
          ticket: ticketPda(seat),
          walletTally: walletTally(limited.publicKey),
          identityTally: identityTally(limitedId),
          systemProgram: SystemProgram.programId,
        })
        .signers([limited])
        .rpc();
    };
    await buy(1, "ORCH-A2");
    await buy(2, "ORCH-A3");
    try {
      await buy(3, "ORCH-A4");
      assert.fail("expected wallet limit");
    } catch (err) {
      assert.include(String(err), "WalletLimit");
    }
  });

  function returnAccounts(holder: PublicKey, payer: PublicKey, seat: number, hash: number[]) {
    return {
      event,
      ticket: ticketPda(seat),
      holder,
      payer,
      escrow: escrowPda(),
      walletTally: walletTally(holder),
      identityTally: identityTally(hash),
      systemProgram: SystemProgram.programId,
    };
  }

  it("holds SOL face value in escrow and refunds a full return to the original payer", async () => {
    const holder = Keypair.generate();
    const hash = Array.from({ length: 32 }, (_, i) => 120 + i);
    const payoutBefore = await provider.connection.getBalance(payout.publicKey);
    await program.methods
      .setRefundPolicy({
        fullRefundUntil: new anchor.BN(now + 10_000),
        partialRefundUntil: new anchor.BN(now + 20_000),
        partialRefundBps: 5_000,
        feeBearer: 1,
        cancelFeeBearer: 0,
      })
      .accounts({ event, authority: provider.wallet.publicKey })
      .rpc();
    await buySeat(holder, 8, "BALC-A1", hash);
    const escrowAfterBuy = await provider.connection.getBalance(escrowPda());
    assert.isAtLeast(escrowAfterBuy, 20_000_000);
    assert.equal(await provider.connection.getBalance(payout.publicKey), payoutBefore);

    const before = await provider.connection.getBalance(holder.publicKey);
    await program.methods
      .returnTicket()
      .accounts(returnAccounts(holder.publicKey, holder.publicKey, 8, hash))
      .signers([holder])
      .rpc();
    const after = await provider.connection.getBalance(holder.publicKey);
    assert.isAbove(after, before);
    const closed = await provider.connection.getAccountInfo(ticketPda(8));
    assert.isNull(closed);
  });

  it("pays a partial refund and refuses a return after the window", async () => {
    const holder = Keypair.generate();
    const hash = Array.from({ length: 32 }, (_, i) => 140 + i);
    await program.methods
      .setRefundPolicy({
        fullRefundUntil: new anchor.BN(now - 10),
        partialRefundUntil: new anchor.BN(now + 20_000),
        partialRefundBps: 5_000,
        feeBearer: 1,
        cancelFeeBearer: 0,
      })
      .accounts({ event, authority: provider.wallet.publicKey })
      .rpc();
    await buySeat(holder, 9, "BALC-A2", hash);
    const escrowBefore = await provider.connection.getBalance(escrowPda());
    await program.methods
      .returnTicket()
      .accounts(returnAccounts(holder.publicKey, holder.publicKey, 9, hash))
      .signers([holder])
      .rpc();
    const escrowAfter = await provider.connection.getBalance(escrowPda());
    assert.equal(escrowBefore - escrowAfter, 10_000_000);

    await program.methods
      .setRefundPolicy({
        fullRefundUntil: new anchor.BN(now - 20),
        partialRefundUntil: new anchor.BN(now - 10),
        partialRefundBps: 5_000,
        feeBearer: 1,
        cancelFeeBearer: 0,
      })
      .accounts({ event, authority: provider.wallet.publicKey })
      .rpc();
    await buySeat(holder, 9, "BALC-A2", hash);
    try {
      await program.methods
        .returnTicket()
        .accounts(returnAccounts(holder.publicKey, holder.publicKey, 9, hash))
        .signers([holder])
        .rpc();
      assert.fail("expected closed refund window");
    } catch (err) {
      assert.include(String(err), "RefundClosed");
    }
  });

  it("blocks a return while inside and after the event, and pays the original payer after a transfer", async () => {
    const buyerKp = Keypair.generate();
    const friend = Keypair.generate();
    const hash = Array.from({ length: 32 }, (_, i) => 160 + i);
    await program.methods
      .setRefundPolicy({
        fullRefundUntil: new anchor.BN(now + 10_000),
        partialRefundUntil: new anchor.BN(now + 20_000),
        partialRefundBps: 5_000,
        feeBearer: 1,
        cancelFeeBearer: 0,
      })
      .accounts({ event, authority: provider.wallet.publicKey })
      .rpc();
    await program.methods
      .setGateRules({
        endsAt: new anchor.BN(now + 90_000),
        graceSecs: new anchor.BN(3600),
        doorLockSecs: new anchor.BN(0),
        reentryMode: 1,
        reentryMax: 0,
        reentryCutoff: new anchor.BN(0),
      })
      .accounts({ event, authority: provider.wallet.publicKey })
      .rpc();

    const inside = Keypair.generate();
    const insideHash = Array.from({ length: 32 }, (_, i) => 170 + i);
    await buySeat(inside, 10, "BALC-A3", insideHash);
    await program.methods.punch().accounts(gateAccounts(10)).signers([staff]).rpc();
    try {
      await program.methods
        .returnTicket()
        .accounts(returnAccounts(inside.publicKey, inside.publicKey, 10, insideHash))
        .signers([inside])
        .rpc();
      assert.fail("expected inside return to fail");
    } catch (err) {
      assert.include(String(err), "InsideVenue");
    }
    await program.methods.passOut().accounts(gateAccounts(10)).signers([staff]).rpc();
    try {
      await program.methods
        .returnTicket()
        .accounts(returnAccounts(inside.publicKey, inside.publicKey, 10, insideHash))
        .signers([inside])
        .rpc();
      assert.fail("expected out-on-pass return to fail");
    } catch (err) {
      assert.include(String(err), "InsideVenue");
    }

    await buySeat(buyerKp, 11, "BALC-A4", hash);
    await program.methods
      .transferTicket()
      .accounts({ event, ticket: ticketPda(11), owner: buyerKp.publicKey, newOwner: friend.publicKey })
      .signers([buyerKp])
      .rpc();
    const friendDrop = await provider.connection.requestAirdrop(friend.publicKey, LAMPORTS_PER_SOL);
    await provider.connection.confirmTransaction(friendDrop);
    const payerBefore = await provider.connection.getBalance(buyerKp.publicKey);
    await program.methods
      .returnTicket()
      .accounts(returnAccounts(friend.publicKey, buyerKp.publicKey, 11, hash))
      .signers([friend])
      .rpc();
    const payerAfter = await provider.connection.getBalance(buyerKp.publicKey);
    assert.equal(payerAfter - payerBefore, 20_000_000);

    await buySeat(buyerKp, 11, "BALC-A4", hash);
    await program.methods
      .setGateRules({
        endsAt: new anchor.BN(Math.floor(Date.now() / 1000) - 180),
        graceSecs: new anchor.BN(0),
        doorLockSecs: new anchor.BN(0),
        reentryMode: 1,
        reentryMax: 0,
        reentryCutoff: new anchor.BN(0),
      })
      .accounts({ event, authority: provider.wallet.publicKey })
      .rpc();
    try {
      await program.methods
        .returnTicket()
        .accounts(returnAccounts(buyerKp.publicKey, buyerKp.publicKey, 11, hash))
        .signers([buyerKp])
        .rpc();
      assert.fail("expected return after the event to fail");
    } catch (err) {
      assert.include(String(err), "EventOver");
    }
  });

  it("lets the artist claim escrow after the deadline and refunds every ticket when the show is cancelled", async () => {
    await program.methods
      .setRefundPolicy({
        fullRefundUntil: new anchor.BN(now + 10_000),
        partialRefundUntil: new anchor.BN(now + 20_000),
        partialRefundBps: 5_000,
        feeBearer: 1,
        cancelFeeBearer: 0,
      })
      .accounts({ event, authority: provider.wallet.publicKey })
      .rpc();
    try {
      await program.methods
        .claimEscrow()
        .accounts({
          event,
          authority: provider.wallet.publicKey,
          payout: payout.publicKey,
          venuePayout: payout.publicKey,
          promoterPayout: payout.publicKey,
          escrow: escrowPda(),
        })
        .rpc();
      assert.fail("expected claim before the deadline to fail");
    } catch (err) {
      assert.include(String(err), "RefundStillOpen");
    }

    await program.methods
      .setRefundPolicy({
        fullRefundUntil: new anchor.BN(now - 30),
        partialRefundUntil: new anchor.BN(now - 10),
        partialRefundBps: 5_000,
        feeBearer: 1,
        cancelFeeBearer: 0,
      })
      .accounts({ event, authority: provider.wallet.publicKey })
      .rpc();
    const payoutBefore = await provider.connection.getBalance(payout.publicKey);
    await program.methods
      .claimEscrow()
      .accounts({
        event,
        authority: provider.wallet.publicKey,
        payout: payout.publicKey,
        venuePayout: payout.publicKey,
        promoterPayout: payout.publicKey,
        escrow: escrowPda(),
      })
      .rpc();
    assert.isAbove(await provider.connection.getBalance(payout.publicKey), payoutBefore);

    const holder = Keypair.generate();
    const hash = Array.from({ length: 32 }, (_, i) => 180 + i);
    await program.methods
      .setGateRules({
        endsAt: new anchor.BN(now + 90_000),
        graceSecs: new anchor.BN(3600),
        doorLockSecs: new anchor.BN(0),
        reentryMode: 1,
        reentryMax: 0,
        reentryCutoff: new anchor.BN(0),
      })
      .accounts({ event, authority: provider.wallet.publicKey })
      .rpc();
    await buySeat(holder, 12, "BALC-A5", hash);
    await program.methods.cancelEvent().accounts({ event, authority: provider.wallet.publicKey }).rpc();
    const before = await provider.connection.getBalance(holder.publicKey);
    await program.methods
      .refundTicket()
      .accounts(returnAccounts(holder.publicKey, holder.publicKey, 12, hash))
      .signers([holder])
      .rpc();
    assert.isAbove(await provider.connection.getBalance(holder.publicKey), before);
  });
});
