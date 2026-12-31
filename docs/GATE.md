# Gate checks, re-entry, and offline doors

A ticket is an admission right for one seat. The failure mode that matters is two people presenting the same right, or a ticket changing hands after someone is already inside.

## What the fan shows

The fan page builds a payload every 30 seconds and draws it as a high-contrast QR. The page asks the fan to turn the brightness up. Signing happens in the browser, so the code still rotates when the phone is offline.

```text
ticketserf.gate.v2 | ticket id | event id | owner | time window
```

The current holder wallet signs that string. The QR carries the payload and the signature. The scanner accepts the current window and the previous one, so a slow camera does not punish an honest fan, and rejects anything older. A screenshot, or a code forwarded after the window, fails that check.

On a successful scan the gate also records that signature for that window and that action. Entry, pass-out, and re-entry are separate actions, so a holder can leave and come back inside the same window. A second presentation of the same scanned action does not get that door twice. The signature is bound to the holder named in the payload. If the ledger owner has changed, the old code fails.

The scanner checks:

1. The signature matches the owner named in the payload.
2. The code is inside the current or previous window.
3. The ledger says that owner still holds the ticket.
4. The ticket is for this event.
5. The ticket is not void or refunded.
6. The gate wallet is on the event's door list.
7. The requested action matches the ticket state.

The gate uses the phone camera. It prefers the browser `BarcodeDetector` API and falls back to jsQR when that API is missing. Paste remains a fallback. A good scan flashes green and plays a short tone, with a haptic pulse when the phone allows it. A rejection flashes red.

## Inside, out on a pass, and done

On first admission the ticket becomes `IN_VENUE`. The gate label is **Inside**. While the ticket is `IN_VENUE` or `OUT_ON_PASS`, the program rejects transfer, listing, and resale. That lock lasts until the event end time plus the grace period, or until the artist or venue unlocks transfers.

A pass-out scan at the exit flips `IN_VENUE` to `OUT_ON_PASS`. The label is **Out on pass**. Scanning in again flips it back to `IN_VENUE`. Re-entry is only for the wallet that first walked in. Transfers stay locked, so a different wallet cannot become the holder and walk back in.

A second entry scan while the ticket is already inside is rejected. That is the anti pass-back check.

The gate shows one of: **Never entered**, **Inside**, **Out on pass**, **Done**. Done means the ticket was refunded, or the event and its grace period have ended.

Before doors, the artist can set a door-lock window. During that window, transfers and resale are closed so a ticket cannot be sold at the door.

## Re-entry rules

The artist or venue sets re-entry to off, unlimited, or a maximum of N returns. An optional cutoff time closes re-entry even if returns remain. The demo defaults are unlimited for Lantern Hours, one return for Marisol Venn, and off for Copper Kite.

On chain, `punch` admits the first entry, `pass_out` records the exit, and `reenter` checks the presented holder, the re-entry mode, the cap, and the cutoff. `set_gate_rules` writes those rules. `unlock_transfers` is the desk override before the show ends.

## Holder photo

First entry can capture a quick photo of the holder. The capture is opt-in on the gate screen and off by default. The demo stores the photo only in that gate browser, keyed by ticket id, and shows it on re-entry. It is not written to the chain, the public ledger, or the fan wallet. A venue that keeps photos in its own system needs its own notice, retention period, and deletion path. This POC should not be pointed at real patron photos.

## Races

Two scanners can see a ticket that has not entered at the same moment.

- **Online, one ledger.** The server applies scans one at a time. The first write wins. The second request is rejected.
- **Online, the program.** Solana serializes writes to the ticket account. The first confirmed admission changes status. The second transaction fails the status check.
- **Two offline scanners.** Each scanner keeps a local record. If both are offline and both admit the same ticket, both local records say admitted. On sync, the first scan the ledger sees wins and the later one is a conflict. The venue desk should treat that as an incident.

## Offline tolerance

The fan app is an installable PWA. After a ticket has been loaded, the rotating gate code is signed on the phone from the wallet key and the current time window. That signature does not need the network. The fan page shows **Offline, ticket ready** when the radio is down and a ticket is already on the phone.

The gate caches the event ticket list, including each holder public key, on the last successful fetch. Offline, it verifies the signature against that cache and records the punch locally. When the radio returns, queued punches sync to the shared ledger. **Buying still needs a connection.** The seat map says so, and checkout stays closed while the phone is offline.

If the phone reports itself offline, the gate queues the scan locally and applies it to the cached ledger so the same phone will not admit the ticket twice. When the radio returns, "Sync offline punches" replays the queue. The app also tries that replay when the browser comes back online.

The cache is only as fresh as the last successful fetch. A ticket transferred after the cache was taken can be rejected or admitted for the previous holder until sync. Venues that care about that case should keep the door online, or refresh the cache at doors-open.

## Multi-gate offline double entry

Two doors that are both offline do not see each other's punches. The same ticket can be admitted at gate A and, a minute later, at gate B. Each phone believes it was first. That is the double-entry risk.

Mitigations that fit this design:

- **Per-gate seat ranges.** Give each door a slice of the room, such as orchestra left versus balcony, and reject a seat outside that slice even when the signature is valid. A fan who walks to the wrong door is sent to the right one. Two offline doors then cannot both own the same seat.
- **Short sync intervals.** When any radio is available, sync punches often, on the order of tens of seconds, so a second door learns about an admission quickly. A door that has been offline longer than that interval should treat a repeat scan as suspect and call the desk.
- **Local mesh or Bluetooth sync, future work.** Doors in the same building could share punches directly, without waiting for the venue uplink. This proof of concept does not implement that mesh. Until it exists, seat ranges and short sync intervals are the practical controls.

A single offline phone still rejects a second scan of a ticket it already admitted. The gap is only between phones that cannot talk to each other.

## What the rotating code does not do

It does not stop a fan from handing the unlocked phone to a friend during the current window, before anyone has scanned it. The first scan wins, and a second entry while the ticket is inside fails. Named tickets, identity limits, and a staff glance at the holder, or the optional photo, are separate controls. This POC does not check a government ID at the door.
