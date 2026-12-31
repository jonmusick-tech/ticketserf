# Legal and risk notes

**Not legal advice.** This is a proof of concept written for engineers and for the person who will publish the repository. It flags issues for qualified counsel in the places where the software would actually be operated. Laws differ by country and by state. Nothing here is a conclusion that a given deployment is lawful.

## Protocol and operator are different jobs

The repository is MIT-licensed software: a Solana program, a static front end, and a small server for checkout and rate limits. Publishing that code is not the same act as selling tickets, holding funds, or admitting people to a room.

An **operator** who deploys the software, takes payment, and delivers tickets is the party who needs counsel, terms of sale, refund rules, tax handling, and whatever licenses the venue and the jurisdiction require. The open-source license does not appoint that operator, and it does not immunize one.

## Venue exclusivity contracts

Many large rooms have primary-ticketing contracts that restrict which seller may sell the room's tickets. Those contracts are private agreements. Open-source software does not override them.

Public antitrust litigation has focused on exclusive ticketing contracts and on whether venues can use more than one primary seller. A March 2026 Justice Department settlement term sheet described limits on some exclusive contracts and tools for alternative primary distribution; that settlement still required court approval. Some states continued to litigate. See the citations in `docs/COMPLAINTS.md`.

A venue should read its own contract before pointing a public onsale at any new system, including this one.

## Payments, Stripe, and money transmission

The demo accepts two payment stories:

- **Devnet SOL**, paid by the fan's wallet to the artist payout account, with a dust protocol fee. No real funds.
- **Card**, through Stripe **test** mode when a test secret is present. If no key is present, the server logs a dry-run and still issues the demo ticket.

In a live deployment, card acquiring, settlement, chargebacks, and who is merchant of record are operator questions. This POC models card sales as Stripe Connect destination charges, with the artist or venue as the connected account, payouts held until after the show or the refund deadline, and refunds that reverse the transfer so the connected account is debited automatically. Those products have their own contracts. Using a processor does not automatically answer money-transmission questions. The demo stays in Stripe test mode or a dry-run.

U.S. FinCEN rules treat money transmission as accepting value from one person and transmitting it to another, subject to exclusions and facts-and-circumstances analysis. A person who only moves funds as an integral part of selling its own goods or services may fall outside the money-transmitter definition. A platform that holds buyer funds and later pays third-party sellers is a different fact pattern. Convertible virtual currency adds another layer: FinCEN's 2019 guidance discusses when businesses handling CVC are money transmitters. See [31 CFR Chapter X](https://www.fincen.gov/system/files/shared/MSB_Final_Rule_Definition_and_OtherRegulations.pdf) and [FIN-2019-G001](https://www.fincen.gov/system/files/2019-05/FinCEN%20Guidance%20CVC%20FINAL%20508.pdf).

State money-transmitter licensing is separate from the federal MSB analysis. Counsel should review the actual flow of funds: who is the seller, who holds the money, and whether SOL settlement is part of the operator's business.

This POC does not custody fan funds. The demo server does not hold a production treasury.

## Securities

A ticket in this system is sold as a right to attend a named event, for a named seat, at a posted price. The intended buyer wants to go to the show.

Under the Howey framework, an investment contract generally involves an investment of money in a common enterprise with an expectation of profit from the efforts of others. A consumptive ticket is a poor fit for that description when it is marketed as admission, not as a stake in a venture. Resale at a capped or face price further reduces a profit story, but marketing still matters: promising appreciation, pooled returns, or managerial efforts that will raise ticket prices would change the analysis.

In 2026 the SEC staff published interpretive material on crypto assets, including categories of digital collectibles and tools. That material is not a ruling on this repository. See [SEC Release 33-11412](https://www.sec.gov/files/rules/interp/2026/33-11412.pdf). Counsel should review the actual offer, the resale rules, and any loyalty token that is not itself a ticket.

Backstage passes and upgrade airdrops in the demo are comps tied to attendance or prior purchases. They should not be described as investments.

## Consumer protection and all-in pricing

The FTC Rule on Unfair or Deceptive Fees requires covered live-event ticket sellers to disclose the total price, including mandatory fees the seller can calculate, clearly and conspicuously, and not to misrepresent fees. [16 CFR Part 464, Federal Register](https://www.federalregister.gov/documents/2025/01/10/2024-30293/rule-on-unfair-or-deceptive-fees).

The demo shows face plus protocol fee as the all-in price. A live operator must also include other mandatory charges and must not add a surprise fee after the fan has chosen a seat. Optional items, if any, must be optional.

Refund promises, delivery promises, and "verified fan" claims are also consumer-protection statements. Do not advertise a control the deployment does not actually enforce.

Some states require a full refund when an event is cancelled. California Business and Professions Code section 22507 says the ticket price of a cancelled event shall be fully refunded within 30 calendar days. [Cal. Bus. & Prof. Code § 22507](https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=BPC&sectionNum=22507). New York Arts and Cultural Affairs Law section 23.08 gives an advance-ticket buyer a refund if the performance is cancelled or rescheduled, with stated exceptions. [N.Y. Arts & Cult. Aff. Law § 23.08](https://www.nysenate.gov/legislation/laws/ACA/23.08). The demo defaults a cancellation to a full refund, with the artist covering the card processing fee. An operator who keeps that fee on a cancelled show needs counsel for each state where tickets are sold. This note is not a conclusion that any particular refund is lawful or required.

## State resale rules

Resale law is local. Two examples counsel often starts with:

- **New York.** Arts and Cultural Affairs Law provisions address ticket pricing, fee disclosure, and refunds for certain resales. Section 25.07 requires disclosure of total cost including ancillary fees. Section 25.29 restricts certain premiums above the established price, with stated exceptions. Some of these provisions have sunset language; check the current text. [§ 25.07](https://www.nysenate.gov/legislation/laws/ACA/25.07), [§ 25.29](https://www.nysenate.gov/legislation/laws/ACA/25.29). Bills to cap resale prices have been introduced; a bill is not a statute until enacted.
- **Arizona.** A.R.S. § 13-3718 restricts certain resales above the printed price plus required charges within 200 feet of a venue entrance, and restricts changing the printed price without the original vendor's written permission. [A.R.S. § 13-3718](https://www.azleg.gov/ars/13/03718.htm).

An artist-set cap in software does not replace a statute, and a statute does not automatically apply to every online resale. The operator needs a state-by-state review for the venues it serves.

Non-transferable tickets and face-value caps can conflict with a fan's expectation that a purchased ticket can be given away. Disclose the rule before payment.

## Privacy

The demo stores:

- a soft-wallet secret in the fan's browser,
- an email used to open that wallet,
- a SHA-256 hash of the email as an identity handle for purchase limits,
- ticket ownership and gate records,
- an optional holder photo, only if gate staff turn that capture on. In the demo the photo stays in the gate browser and is shown again at re-entry. It is not stored on chain.

The email hash is not anonymous if the email is guessable. It is a limit key, not a privacy proof.

Optional Stripe Identity, if an operator enables it, sends identity documents to Stripe under Stripe's terms. That is a KYC mode. The default POC path does not require it.

A public deployment needs a privacy notice, a retention period, a deletion path, and a decision about whether gate staff see a fan's email. This POC shows wallet labels in the demo UI and should not be pointed at real patron data.

Browser storage of a signing key is a proof-of-concept convenience. It is not a custody design. A lost browser profile is a lost demo wallet.

## Other operational risks

- Devnet and local validators can reset. Do not treat demo tickets as durable records.
- Offline gate admission can double-admit. See `docs/GATE.md`.
- A compromised artist authority can mint, cancel, and change rules. Production authority should be a multisig, such as a Squads vault, not a laptop key.
- Metadata URIs, if later stored on Arweave or IPFS, are public. Do not put personal data in ticket metadata.

## What to ask counsel before any real event

1. Who is the seller and the merchant of record?
2. Does the venue contract allow this seller?
3. What all-in price, tax, and refund terms will be shown?
4. Which state resale and bot statutes apply?
5. Does the payment and SOL flow raise money-transmission questions?
6. Are tickets, passes, and any loyalty items marketed only as admission?
7. What personal data is collected, and on what legal basis?
