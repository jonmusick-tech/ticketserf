# Gate checks, double spend, and offline doors

A ticket is an admission right for one seat. The failure mode that matters is two people presenting the same right.

## What the fan shows

The fan page builds a payload every 30 seconds:

```text
ticketserf.gate.v1 | ticket id | event id | owner | time window
```

The holder's wallet signs that string. The QR code carries the payload and the signature. A screenshot is a signature for a window that is already dying. The scanner accepts the current window and the previous one, so a slow camera does not punish an honest fan, and rejects anything older.

The scanner then checks:

1. The signature matches the owner named in the payload.
2. The ledger says that owner still holds the ticket.
3. The ticket is for this event.
4. The ticket is not already punched, void, or refunded.
5. The gate wallet is on the event's door list.

## The bounce-back punch

On a successful check, the ticket status becomes `punched`, with the time and the gate wallet. The fan page redraws the art with a punched mark. That punched record is the bounce-back: the stub remains visible, and it no longer opens the door.

On chain, `punch` requires the gate staff signer and the gate PDA. The ticket account moves from active or listed to punched. A second `punch` returns `AlreadyPunched`.

## Races

Two scanners can see an unpunched ticket at the same moment.

- **Online, one ledger.** The server applies punches one at a time. The first write wins. The second request receives HTTP 409 and "Already punched."
- **Online, the program.** Solana serializes writes to the ticket account. The first confirmed punch changes status. The second transaction fails the status check. There is no "both admitted" outcome on a confirmed ledger.
- **Two offline scanners.** Each scanner keeps a local punch set. If both are offline and both admit the same ticket, both local records say admitted. That is a real failure of offline mode, not a clever one. On sync, the server or program accepts the first punch it sees and rejects the later one. The venue desk should treat a sync conflict as an incident: one of those two admissions was wrong, and staff need the timestamps. TicketSerf does not pretend a disconnected door is as strong as a connected one.

## Offline tolerance

If the phone reports itself offline, the gate queues the punch locally and applies it to the cached ledger so the same phone will not admit the ticket twice. When the radio returns, "Sync offline punches" replays the queue. A ticket already punched by another door is rejected at sync and listed as a conflict.

The cache is only as fresh as the last successful fetch. A ticket transferred after the cache was taken can be rejected or, worse, admitted for the previous holder until sync. Venues that care about that case should keep the door online, or refresh the cache at doors-open.

## What the rotating code does not do

It does not stop a fan from handing the unlocked phone to a friend during the current window. It stops a copied image from working later. Named tickets, identity limits, and a staff glance at the holder are separate controls. This POC does not check a government ID at the door.
