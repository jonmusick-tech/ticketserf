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
        seatsTotal: 8,
        cosigner: PublicKey.default,
      })
      .accounts({
        event,
        authority: provider.wallet.publicKey,
        payout: payout.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    const ev = await program.account.event.fetch(event);
    assert.equal(ev.name, "Night Windows");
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
        payout: payout.publicKey,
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
        payout: payout.publicKey,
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
          payout: payout.publicKey,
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
});
