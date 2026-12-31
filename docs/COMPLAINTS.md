# Public complaints, and what this system does about them

This note collects recurring public complaints about Ticketmaster and its parent, Live Nation, from hearings, agency filings, consumer comments, and news reports. It is a map for the proof of concept, not a finding of fact about any pending case. Allegations in a complaint are allegations. Settlements and verdicts are described as such.

TicketSerf is not affiliated with those companies. The product UI does not use their names or marks.

## 1. Fees revealed late, and fees that are hard to explain

**Complaint.** Fans and consumer groups have long said the advertised ticket price was not the price at checkout. Consumer Reports told the FTC in 2018 that more than 6,600 members wrote in, many describing fees that appeared only at the end of the purchase. [Consumer Reports comment, 5 December 2018](https://advocacy.consumerreports.org/wp-content/uploads/2018/12/Consumer-Reports-comment-on-Online-Ticketing-120518.pdf).

In September 2025 the FTC and state attorneys general sued Live Nation and Ticketmaster, alleging that list prices omitted mandatory fees that could raise the consumer's cost by 30 percent or more, and that the companies had internally described a "bait and switch" display. [FTC complaint PDF](https://search.ftc.gov/system/files/ftc_gov/pdf/FTCvLiveNation-Ticketmaster-Complaint-filed.pdf); [AP, 18 September 2025](https://apnews.com/article/ticketmaster-live-nation-ftc-tickets-lawsuit-16e87186902b029f2a4fda5334f12baf).

The FTC's Rule on Unfair or Deceptive Fees, effective May 2025, requires live-event ticket sellers to show the total price, including mandatory fees the seller knows and can calculate, before the consumer pays. [Federal Register, 10 January 2025](https://www.federalregister.gov/documents/2025/01/10/2024-30293/rule-on-unfair-or-deceptive-fees). Ticketmaster said it would show all-in prices as the rule took effect. [AP, 12 May 2025](https://apnews.com/article/ticketmaster-concert-fees-tickets-79923046fbb8ad53583ff761aab7f1d2). The rule does not, by itself, cap the size of a fee. [CNBC, 13 May 2025](https://www.cnbc.com/2025/05/13/ftcs-new-rule-on-ticket-prices-wont-bring-costs-down-experts-say.html).

**What TicketSerf does.** The event card shows one all-in price: artist face price plus a dust protocol fee. The program caps that protocol fee. The breakdown is visible, and the total does not change between the seat map and the buy button.

**What it does not do.** A real card payment has a processor cost. Taxes vary by place. An operator who adds either must show them in the all-in price. This POC does not compute local tax.

## 2. Dynamic and "platinum" pricing

**Complaint.** Fans have objected when primary prices jump with demand, including during onsales for high-demand tours. A March 2026 Senate staff report said Ticketmaster promoted dynamic-pricing tools to artists and that dynamically priced concert tickets rose sharply from 2019 to 2022. [Senate HSGAC staff report, 16 March 2026](https://www.hsgac.senate.gov/wp-content/uploads/2026_03_16-Live-Event-Ticket-Report-1.pdf). Artists including Robert Smith of The Cure have publicly rejected dynamic pricing. [Rolling Stone, 14 October 2024](https://www.rollingstone.com/music/music-news/the-cure-robert-smith-ticketmaster-scam-1235132969/). News reports in 2026 described fan anger at high primary prices on specific tours; those reports also note that organizers, not only the platform, set prices. [TicketNews, 10 December 2026](https://www.ticketnews.com/2026/12/ella-langley-ticket-prices-backlash/).

**What TicketSerf does.** The demo uses posted face prices by seat or section. There is no demand curve in the buy path. An artist who wants tiers sets them on the seat map before the sale.

**What it does not do.** It does not stop an artist or promoter from choosing a high face price. All-in display makes a high price visible. It does not make the price low.

## 3. Bots, brokers, and purchase limits that did not hold

**Complaint.** The FTC complaint alleges that posted ticket limits were not enforced against brokers who used many accounts, and that Ticketmaster earned large resale-fee revenue. The complaint cites the Better Online Ticket Sales (BOTS) Act. [FTC complaint](https://search.ftc.gov/system/files/ftc_gov/pdf/FTCvLiveNation-Ticketmaster-Complaint-filed.pdf); [Reuters, 18 September 2025](https://www.reuters.com/legal/litigation/ftc-accuses-live-nation-ticketmaster-colluding-with-ticket-brokers-2025-09-18/). In 2026 a federal court denied a motion to dismiss; the case continued. [Order denying motion to dismiss](https://search.ftc.gov/system/files/ftc_gov/pdf/LiveNation-OrderDenyingMTD.pdf).

**What TicketSerf does.** The program enforces a per-wallet cap and a per-identity-hash cap at mint. The demo server rate-limits requests. A drawing mode replaces the footrace for a hot show. Card checkout, when Stripe test keys exist, can sit behind Stripe Radar on the operator's Stripe account. Identity hashing uses the email the fan typed; it is not proof of a unique human.

**What it does not do.** A determined buyer can use many emails and many wallets. Rate limits slow a script; they do not identify a person. Optional Stripe Identity is a KYC mode, with the privacy cost that implies. This POC prefers the non-KYC path and says so. It does not claim to have solved bots.

## 4. The November 2022 onsale collapse

**Complaint.** During the November 2022 presale for Taylor Swift's Eras Tour, Ticketmaster's site failed under extreme traffic. The company said it received 3.5 billion requests that day. Fans reported hours-long queues, a cancelled general sale, and immediate high resale prices. [CBS News](https://www.cbsnews.com/news/taylor-swift-fans-battle-ticket-bots-and-ticketmaster/). Fans sued, alleging the presale was mishandled and that verified-fan codes exceeded supply. [Hollywood Reporter, 5 December 2022](https://www.hollywoodreporter.com/music/music-news/taylor-swift-fans-lawsuit-ticketmaster-live-nation-eras-tour-1235275035/). At a January 2023 Senate Judiciary hearing, Live Nation's president accepted responsibility for the failed sale and attributed it to traffic and attacks. [Hearing record](https://www.govinfo.gov/content/pkg/CHRG-118shrg52250/html/CHRG-118shrg52250.htm).

**What TicketSerf does.** A hot event can be set to drawing mode: fans enter, and seats are awarded later. That removes the advantage of the fastest script at the moment of sale. The demo's Marisol Venn show uses this mode.

**What it does not do.** A drawing does not create more seats. A badly run drawing can still disappoint most entrants. The POC awards entries in the demo ledger; it does not yet run a public, verifiable random draw with a published seed. That is unfinished work, and a drawing that cannot be audited is only a politer queue.

## 5. Transfer restrictions and a closed ticket ecosystem

**Complaint.** At the January 2023 hearing, senators questioned rotating digital barcodes and whether resale outside the primary platform was practical. Live Nation's president said the company had no plan to ban third-party resale, and also said artists should be able to set transfer rules, including non-transferability. [Hearing transcript](https://www.govinfo.gov/content/pkg/CHRG-118shrg52250/html/CHRG-118shrg52250.htm); [written responses](https://www.judiciary.senate.gov/imo/media/doc/2023-01-24%20-%20QFR%20Responses%20-%20Berchtold.pdf). Critics argued that a barcode that only works inside one company's app raises switching costs. Consumer advocates have also argued that fans should be able to give or resell a ticket they bought.

**What TicketSerf does.** Transfer rules are written on the event and enforced by the program: face-value resale, a cap, a royalty, a time window, or a lock until the artist opens transfers. A transfer changes the owner on the ledger. The gate checks the current owner, not a screenshot from the previous one. The rules are visible before purchase.

**What it does not do.** An artist can still lock transfers. Some fans experience that as protection from scalpers; others experience it as a loss of a ticket they paid for. TicketSerf does not decide that policy. It makes the policy explicit and hard to bypass quietly. State law may limit how far a lock can go; see `docs/LEGAL.md`.

## 6. Scalped resale prices

**Complaint.** After constrained onsales, fans reported paying many times face value on resale markets. The Eras Tour reporting is one widely cited example. [CBS News](https://www.cbsnews.com/news/taylor-swift-fans-battle-ticket-bots-and-ticketmaster/). The FTC complaint alleges that weak enforcement of primary limits fed the resale market, where the platform could charge fees again. [FTC complaint](https://search.ftc.gov/system/files/ftc_gov/pdf/FTCvLiveNation-Ticketmaster-Complaint-filed.pdf).

**What TicketSerf does.** Default demo rules are face-value resale or a modest cap, plus an optional artist royalty. A listing above the cap is rejected on chain.

**What it does not do.** A cap on this ledger does not stop a sale arranged off-platform if the buyer never checks the ledger. The gate still requires the current on-ledger owner, which makes an off-platform sale unsafe for the buyer. That is the point of the punch check. It is not a police force for street scalping.

## 7. Refunds, delays, and cancelled shows

**Complaint.** Consumer comments collected by Consumer Reports described confusion about what was bought and whether a ticket was legitimate, alongside fee complaints. [Consumer Reports, 2018](https://advocacy.consumerreports.org/wp-content/uploads/2018/12/Consumer-Reports-comment-on-Online-Ticketing-120518.pdf). Fans have separately reported slow refunds when shows were postponed rather than cancelled; those accounts are widespread in consumer press, and policies differ by event. New York law requires certain resale refunds when a show is cancelled. [N.Y. Arts & Cult. Aff. Law § 25.07](https://www.nysenate.gov/legislation/laws/ACA/25.07).

**What TicketSerf does.** Each event carries a refund policy: full, then partial, then none. SOL face value sits in escrow until the refund deadline. The current holder can return an unused ticket, and the refund goes to the original payer. A cancelled show refunds every remaining ticket. Card refunds use Stripe test mode when a PaymentIntent was stored, and a dry-run otherwise. See [docs/REFUNDS.md](REFUNDS.md).

**What it does not do.** The demo does not automate a postponement policy or a statutory deadline. A real operator still has to publish the policy, fund the escrow by selling tickets, and follow the refund law that applies to that room.

## 8. Venue exclusivity and switching costs

**Complaint.** The U.S. Department of Justice sued Live Nation and Ticketmaster in 2024, alleging monopolization tied in part to exclusive venue ticketing contracts. In March 2026 the Justice Department announced a settlement term sheet that, among other things, addressed exclusive contracts, a fee cap at certain amphitheaters, and tools for venues to use other primary sellers. The settlement is not final until a court enters a judgment. A number of states continued the trial; reporting in April 2026 described a jury verdict against the companies in the states' case, with remedies still to be decided. [DOJ settlement notice](https://www.justice.gov/atr/media/1443801/dl); [proposed final judgment](https://www.justice.gov/atr/media/1446036/dl); [Live Nation statement, 9 March 2026](https://news.livenationentertainment.com/statements/live-nation-entertainment-reaches-settlement-with-u-s-department-of-justice).

**What TicketSerf does.** The software is MIT-licensed. A venue can run its own deployment, import its own seat map, and keep its own door list. Nothing in the program requires a single operator.

**What it does not do.** Open-source code does not cancel a private exclusivity contract. A venue under such a contract may be unable to use this system for covered events until the contract allows it. That is a legal and commercial constraint, not a software feature. See `docs/LEGAL.md`.

## Summary

| Complaint | Addressed in this POC? |
| --- | --- |
| Hidden or late fees | Yes, all-in display and a capped dust fee |
| Dynamic pricing | Yes, posted prices only; artists can still set high faces |
| Bots and broken limits | Partly: wallet and identity caps, rate limits, drawings |
| Onsale collapse | Partly: drawing mode; verifiable draw still unfinished |
| Transfer lock-in | Partly: artist rules are explicit and enforced; locks remain possible |
| Scalped resale | Partly: on-ledger caps; off-ledger deals are unsafe for the buyer |
| Refunds | Yes, for the demo policy: full, partial, waitlist, escrow, and cancellation |
| Venue exclusivity | The code is portable; contracts may still forbid its use |
