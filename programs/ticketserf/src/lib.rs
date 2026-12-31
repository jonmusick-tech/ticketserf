//! TicketSerf — on-chain rules for discrete-seat event tickets.
//!
//! The program is the humble ledger: it records who may enter, enforces the
//! artist's resale rules, and punches a ticket once. It does not set prices
//! beyond what the artist wrote down, and it does not hide a fee.

use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};

declare_id!("4j7E4o2CK3US3fp9xDhprusThaowipjWQEDX4a5yVVMJ");

pub const RESALE_OPEN: u8 = 0;
pub const RESALE_CAP: u8 = 1;
pub const RESALE_FACE: u8 = 2;
pub const RESALE_LOCKED: u8 = 3;

pub const SALE_OPEN: u8 = 0;
pub const SALE_DRAW: u8 = 1;

pub const KIND_SEAT: u8 = 0;
pub const KIND_GA: u8 = 1;
pub const KIND_BACKSTAGE: u8 = 2;
pub const KIND_UPGRADE: u8 = 3;

pub const STATUS_ACTIVE: u8 = 0;
pub const STATUS_LISTED: u8 = 1;
pub const STATUS_PUNCHED: u8 = 2;
pub const STATUS_VOID: u8 = 3;
pub const STATUS_IN_VENUE: u8 = 4;
pub const STATUS_OUT_ON_PASS: u8 = 5;

pub const REENTRY_OFF: u8 = 0;
pub const REENTRY_UNLIMITED: u8 = 1;
pub const REENTRY_CAPPED: u8 = 2;

pub const FEE_ARTIST: u8 = 0;
pub const FEE_BUYER: u8 = 1;
pub const FULL_REFUND_LEAD_SECS: i64 = 2 * 24 * 60 * 60;
pub const PARTIAL_REFUND_LEAD_SECS: i64 = 12 * 60 * 60;

pub const DEFAULT_SHOW_SECS: i64 = 4 * 60 * 60;
pub const DEFAULT_GRACE_SECS: i64 = 60 * 60;
pub const DEFAULT_DOOR_LOCK_SECS: i64 = 30 * 60;

#[program]
pub mod ticketserf {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>, protocol_fee_lamports: u64) -> Result<()> {
        require!(protocol_fee_lamports <= 50_000, TicketError::FeeTooHigh);
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.admin.key();
        config.treasury = ctx.accounts.treasury.key();
        config.protocol_fee_lamports = protocol_fee_lamports;
        config.bump = ctx.bumps.config;
        Ok(())
    }

    pub fn create_event(ctx: Context<CreateEvent>, args: CreateEventArgs) -> Result<()> {
        require!(args.name.len() <= 48, TicketError::NameTooLong);
        require!(args.artist_name.len() <= 48, TicketError::NameTooLong);
        require!(args.venue_name.len() <= 48, TicketError::NameTooLong);
        require!(args.max_per_wallet > 0, TicketError::BadLimit);
        require!(args.max_per_identity > 0, TicketError::BadLimit);
        require!(args.resale_mode <= RESALE_LOCKED, TicketError::BadRule);
        require!(args.sale_mode <= SALE_DRAW, TicketError::BadRule);
        require!(args.seats_total > 0, TicketError::BadLimit);
        require!(
            args.transfer_closes_at >= args.transfer_opens_at,
            TicketError::BadWindow
        );

        let event = &mut ctx.accounts.event;
        event.authority = ctx.accounts.authority.key();
        event.payout = ctx.accounts.payout.key();
        event.venue_payout = ctx.accounts.venue_payout.key();
        event.promoter_payout = ctx.accounts.promoter_payout.key();
        event.artist_bps = 8_000;
        event.venue_bps = 1_500;
        event.promoter_bps = 500;
        event.cosigner = args.cosigner;
        event.event_id = args.event_id;
        event.name = args.name;
        event.artist_name = args.artist_name;
        event.venue_name = args.venue_name;
        event.starts_at = args.starts_at;
        event.doors_at = args.doors_at;
        event.face_price_lamports = args.face_price_lamports;
        event.max_per_wallet = args.max_per_wallet;
        event.max_per_identity = args.max_per_identity;
        event.resale_mode = args.resale_mode;
        event.resale_cap_bps = args.resale_cap_bps;
        event.royalty_bps = args.royalty_bps;
        event.transfer_opens_at = args.transfer_opens_at;
        event.transfer_closes_at = args.transfer_closes_at;
        event.sale_mode = args.sale_mode;
        event.seats_total = args.seats_total;
        event.seats_sold = 0;
        event.cancelled = false;
        event.ends_at = args.starts_at.saturating_add(DEFAULT_SHOW_SECS);
        event.grace_secs = DEFAULT_GRACE_SECS;
        event.door_lock_secs = DEFAULT_DOOR_LOCK_SECS;
        event.reentry_mode = REENTRY_UNLIMITED;
        event.reentry_max = 0;
        event.reentry_cutoff = 0;
        event.transfers_unlocked = false;
        event.full_refund_until = args.starts_at.saturating_sub(FULL_REFUND_LEAD_SECS);
        event.partial_refund_until = args.starts_at.saturating_sub(PARTIAL_REFUND_LEAD_SECS);
        event.partial_refund_bps = 5_000;
        event.fee_bearer = FEE_BUYER;
        event.cancel_fee_bearer = FEE_ARTIST;
        event.escrow_claimed = false;
        event.bump = ctx.bumps.event;

        let escrow = &mut ctx.accounts.escrow;
        escrow.event = event.key();
        escrow.bump = ctx.bumps.escrow;
        Ok(())
    }

    pub fn set_refund_policy(ctx: Context<AuthEvent>, args: SetRefundPolicyArgs) -> Result<()> {
        require!(args.partial_refund_bps <= 10_000, TicketError::BadRule);
        require!(args.fee_bearer <= FEE_BUYER, TicketError::BadRule);
        require!(args.cancel_fee_bearer <= FEE_BUYER, TicketError::BadRule);
        require!(
            args.partial_refund_until >= args.full_refund_until,
            TicketError::BadWindow
        );
        let event = &mut ctx.accounts.event;
        event.full_refund_until = args.full_refund_until;
        event.partial_refund_until = args.partial_refund_until;
        event.partial_refund_bps = args.partial_refund_bps;
        event.fee_bearer = args.fee_bearer;
        event.cancel_fee_bearer = args.cancel_fee_bearer;
        Ok(())
    }

    pub fn set_gate_rules(ctx: Context<AuthEvent>, args: SetGateRulesArgs) -> Result<()> {
        require!(args.reentry_mode <= REENTRY_CAPPED, TicketError::BadRule);
        require!(args.grace_secs >= 0, TicketError::BadWindow);
        require!(args.door_lock_secs >= 0, TicketError::BadWindow);
        require!(args.ends_at > 0, TicketError::BadWindow);
        let event = &mut ctx.accounts.event;
        event.ends_at = args.ends_at;
        event.grace_secs = args.grace_secs;
        event.door_lock_secs = args.door_lock_secs;
        event.reentry_mode = args.reentry_mode;
        event.reentry_max = args.reentry_max;
        event.reentry_cutoff = args.reentry_cutoff;
        Ok(())
    }

    pub fn unlock_transfers(ctx: Context<AuthEvent>) -> Result<()> {
        ctx.accounts.event.transfers_unlocked = true;
        Ok(())
    }

    pub fn set_split(ctx: Context<AuthEvent>, artist_bps: u16, venue_bps: u16, promoter_bps: u16) -> Result<()> {
        require!(
            artist_bps as u32 + venue_bps as u32 + promoter_bps as u32 == 10_000,
            TicketError::BadRule
        );
        let event = &mut ctx.accounts.event;
        event.artist_bps = artist_bps;
        event.venue_bps = venue_bps;
        event.promoter_bps = promoter_bps;
        Ok(())
    }

    pub fn set_rules(ctx: Context<AuthEvent>, args: SetRulesArgs) -> Result<()> {
        require!(args.resale_mode <= RESALE_LOCKED, TicketError::BadRule);
        require!(
            args.transfer_closes_at >= args.transfer_opens_at,
            TicketError::BadWindow
        );
        let event = &mut ctx.accounts.event;
        event.resale_mode = args.resale_mode;
        event.resale_cap_bps = args.resale_cap_bps;
        event.royalty_bps = args.royalty_bps;
        event.transfer_opens_at = args.transfer_opens_at;
        event.transfer_closes_at = args.transfer_closes_at;
        event.max_per_wallet = args.max_per_wallet;
        event.max_per_identity = args.max_per_identity;
        Ok(())
    }

    pub fn assign_gate(ctx: Context<AssignGate>) -> Result<()> {
        let staff = &mut ctx.accounts.gate;
        staff.event = ctx.accounts.event.key();
        staff.staff = ctx.accounts.staff.key();
        staff.active = true;
        staff.bump = ctx.bumps.gate;
        Ok(())
    }

    /// Authority mint after a card payment (or a dry-run). Buyer need not sign.
    pub fn mint_ticket(ctx: Context<MintTicket>, args: MintArgs) -> Result<()> {
        mint_inner(
            &mut ctx.accounts.event,
            &mut ctx.accounts.ticket,
            &mut ctx.accounts.wallet_tally,
            &mut ctx.accounts.identity_tally,
            ctx.accounts.buyer.key(),
            args,
            ctx.bumps.ticket,
            ctx.bumps.wallet_tally,
            ctx.bumps.identity_tally,
            false,
        )
    }

    /// Fan pays the posted all-in price in lamports. Face sits in the event
    /// escrow until the refund deadline; the dust protocol fee goes to the treasury.
    pub fn buy_with_sol(ctx: Context<BuyWithSol>, args: MintArgs) -> Result<()> {
        require!(
            ctx.accounts.event.sale_mode == SALE_OPEN,
            TicketError::DrawOnly
        );
        require_keys_eq!(
            ctx.accounts.escrow.event,
            ctx.accounts.event.key(),
            TicketError::WrongEvent
        );
        let face = ctx.accounts.event.face_price_lamports;
        let fee = ctx.accounts.config.protocol_fee_lamports;

        if face > 0 {
            transfer(
                CpiContext::new(
                    ctx.accounts.system_program.key(),
                    Transfer {
                        from: ctx.accounts.buyer.to_account_info(),
                        to: ctx.accounts.escrow.to_account_info(),
                    },
                ),
                face,
            )?;
        }
        if fee > 0 {
            transfer(
                CpiContext::new(
                    ctx.accounts.system_program.key(),
                    Transfer {
                        from: ctx.accounts.buyer.to_account_info(),
                        to: ctx.accounts.treasury.to_account_info(),
                    },
                ),
                fee,
            )?;
        }
        mint_inner(
            &mut ctx.accounts.event,
            &mut ctx.accounts.ticket,
            &mut ctx.accounts.wallet_tally,
            &mut ctx.accounts.identity_tally,
            ctx.accounts.buyer.key(),
            args,
            ctx.bumps.ticket,
            ctx.bumps.wallet_tally,
            ctx.bumps.identity_tally,
            true,
        )
    }

    pub fn enter_draw(ctx: Context<EnterDraw>, identity_hash: [u8; 32]) -> Result<()> {
        let event = &ctx.accounts.event;
        require!(!event.cancelled, TicketError::EventCancelled);
        require!(event.sale_mode == SALE_DRAW, TicketError::NotADraw);
        let entry = &mut ctx.accounts.entry;
        entry.event = event.key();
        entry.entrant = ctx.accounts.entrant.key();
        entry.identity_hash = identity_hash;
        entry.awarded = false;
        entry.bump = ctx.bumps.entry;
        Ok(())
    }

    pub fn award_draw(ctx: Context<AwardDraw>, args: MintArgs) -> Result<()> {
        require!(
            ctx.accounts.event.sale_mode == SALE_DRAW,
            TicketError::NotADraw
        );
        require!(!ctx.accounts.entry.awarded, TicketError::AlreadyAwarded);
        require_keys_eq!(
            ctx.accounts.entry.entrant,
            ctx.accounts.buyer.key(),
            TicketError::Unauthorized
        );
        ctx.accounts.entry.awarded = true;
        mint_inner(
            &mut ctx.accounts.event,
            &mut ctx.accounts.ticket,
            &mut ctx.accounts.wallet_tally,
            &mut ctx.accounts.identity_tally,
            ctx.accounts.buyer.key(),
            args,
            ctx.bumps.ticket,
            ctx.bumps.wallet_tally,
            ctx.bumps.identity_tally,
            false,
        )
    }

    pub fn transfer_ticket(ctx: Context<TransferTicket>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let event = &ctx.accounts.event;
        let ticket = &mut ctx.accounts.ticket;
        require!(!event.cancelled, TicketError::EventCancelled);
        require_transferable(event, ticket, now)?;
        require_keys_eq!(ticket.owner, ctx.accounts.owner.key(), TicketError::Unauthorized);
        require!(event.resale_mode != RESALE_LOCKED, TicketError::TransferLocked);
        require!(
            ticket.kind != KIND_BACKSTAGE,
            TicketError::PassNotTransferable
        );

        ticket.owner = ctx.accounts.new_owner.key();
        ticket.status = STATUS_ACTIVE;
        ticket.list_price_lamports = 0;
        ticket.entered_by = Pubkey::default();
        ticket.reentry_count = 0;
        Ok(())
    }

    pub fn list_for_resale(ctx: Context<ListResale>, price_lamports: u64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let event = &ctx.accounts.event;
        let ticket = &mut ctx.accounts.ticket;
        require!(!event.cancelled, TicketError::EventCancelled);
        require_keys_eq!(ticket.owner, ctx.accounts.owner.key(), TicketError::Unauthorized);
        require!(ticket.status == STATUS_ACTIVE, TicketError::TicketNotTransferable);
        require_transfer_open(event, ticket, now)?;
        require!(event.resale_mode != RESALE_LOCKED, TicketError::TransferLocked);
        require!(ticket.kind != KIND_BACKSTAGE, TicketError::PassNotTransferable);
        require!(price_lamports > 0, TicketError::BadPrice);

        let cap = resale_cap(event, ticket.face_paid_lamports)?;
        require!(price_lamports <= cap, TicketError::PriceAboveCap);

        ticket.status = STATUS_LISTED;
        ticket.list_price_lamports = price_lamports;
        Ok(())
    }

    pub fn cancel_listing(ctx: Context<CancelListing>) -> Result<()> {
        let ticket = &mut ctx.accounts.ticket;
        require_keys_eq!(ticket.owner, ctx.accounts.owner.key(), TicketError::Unauthorized);
        require!(ticket.status == STATUS_LISTED, TicketError::NotListed);
        ticket.status = STATUS_ACTIVE;
        ticket.list_price_lamports = 0;
        Ok(())
    }

    pub fn buy_resale(ctx: Context<BuyResale>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let event = &ctx.accounts.event;
        require!(!event.cancelled, TicketError::EventCancelled);
        require!(event.resale_mode != RESALE_LOCKED, TicketError::TransferLocked);

        let ticket = &mut ctx.accounts.ticket;
        require_transfer_open(event, ticket, now)?;
        require!(ticket.status == STATUS_LISTED, TicketError::NotListed);
        require_keys_eq!(ticket.owner, ctx.accounts.seller.key(), TicketError::Unauthorized);
        require!(
            ctx.accounts.buyer.key() != ctx.accounts.seller.key(),
            TicketError::Unauthorized
        );

        let price = ticket.list_price_lamports;
        let cap = resale_cap(event, ticket.face_paid_lamports)?;
        require!(price <= cap, TicketError::PriceAboveCap);

        let royalty = price
            .checked_mul(event.royalty_bps as u64)
            .ok_or(TicketError::MathOverflow)?
            / 10_000;
        let seller_cut = price
            .checked_sub(royalty)
            .ok_or(TicketError::MathOverflow)?;

        if seller_cut > 0 {
            transfer(
                CpiContext::new(
                    ctx.accounts.system_program.key(),
                    Transfer {
                        from: ctx.accounts.buyer.to_account_info(),
                        to: ctx.accounts.seller.to_account_info(),
                    },
                ),
                seller_cut,
            )?;
        }
        if royalty > 0 {
            transfer(
                CpiContext::new(
                    ctx.accounts.system_program.key(),
                    Transfer {
                        from: ctx.accounts.buyer.to_account_info(),
                        to: ctx.accounts.payout.to_account_info(),
                    },
                ),
                royalty,
            )?;
        }

        ticket.owner = ctx.accounts.buyer.key();
        ticket.status = STATUS_ACTIVE;
        ticket.list_price_lamports = 0;
        Ok(())
    }

    /// First admission. The ticket becomes IN_VENUE. A second entry while
    /// inside fails. Concurrent admits serialize on the ticket account.
    pub fn punch(ctx: Context<Punch>) -> Result<()> {
        require_gate(&ctx.accounts.gate, &ctx.accounts.event, &ctx.accounts.staff)?;
        let event = &ctx.accounts.event;
        require!(!event.cancelled, TicketError::EventCancelled);

        let ticket = &mut ctx.accounts.ticket;
        require_keys_eq!(ticket.event, event.key(), TicketError::WrongEvent);
        require!(ticket.status != STATUS_IN_VENUE, TicketError::AlreadyInside);
        require!(
            ticket.status == STATUS_ACTIVE || ticket.status == STATUS_LISTED,
            TicketError::AlreadyPunched
        );

        let now = Clock::get()?.unix_timestamp;
        ticket.status = STATUS_IN_VENUE;
        ticket.punched_at = now;
        ticket.punch_gate = ctx.accounts.staff.key();
        ticket.entered_by = ticket.owner;
        ticket.list_price_lamports = 0;
        Ok(())
    }

    /// Exit scan. Inside becomes out on a pass. Transfers stay locked.
    pub fn pass_out(ctx: Context<Punch>) -> Result<()> {
        require_gate(&ctx.accounts.gate, &ctx.accounts.event, &ctx.accounts.staff)?;
        require!(!ctx.accounts.event.cancelled, TicketError::EventCancelled);
        let ticket = &mut ctx.accounts.ticket;
        require_keys_eq!(ticket.event, ctx.accounts.event.key(), TicketError::WrongEvent);
        require!(ticket.status == STATUS_IN_VENUE, TicketError::NotInside);
        ticket.status = STATUS_OUT_ON_PASS;
        ticket.punch_gate = ctx.accounts.staff.key();
        Ok(())
    }

    /// Re-entry for the wallet that first walked in. A different holder fails
    /// even if someone tries to present the ticket.
    pub fn reenter(ctx: Context<Punch>, presented_owner: Pubkey) -> Result<()> {
        require_gate(&ctx.accounts.gate, &ctx.accounts.event, &ctx.accounts.staff)?;
        let event = &ctx.accounts.event;
        require!(!event.cancelled, TicketError::EventCancelled);
        let now = Clock::get()?.unix_timestamp;
        require!(event.reentry_mode != REENTRY_OFF, TicketError::ReentryClosed);
        if event.reentry_cutoff != 0 {
            require!(now <= event.reentry_cutoff, TicketError::ReentryClosed);
        }

        let ticket = &mut ctx.accounts.ticket;
        require_keys_eq!(ticket.event, event.key(), TicketError::WrongEvent);
        require!(ticket.status != STATUS_IN_VENUE, TicketError::AlreadyInside);
        require!(ticket.status == STATUS_OUT_ON_PASS, TicketError::NotOnPass);
        require_keys_eq!(ticket.owner, presented_owner, TicketError::WrongHolder);
        require_keys_eq!(ticket.entered_by, presented_owner, TicketError::WrongHolder);
        if event.reentry_mode == REENTRY_CAPPED {
            require!(ticket.reentry_count < event.reentry_max, TicketError::ReentryLimit);
        }
        ticket.reentry_count = ticket
            .reentry_count
            .checked_add(1)
            .ok_or(TicketError::MathOverflow)?;
        ticket.status = STATUS_IN_VENUE;
        ticket.punch_gate = ctx.accounts.staff.key();
        Ok(())
    }

    pub fn cancel_event(ctx: Context<AuthEvent>) -> Result<()> {
        ctx.accounts.event.cancelled = true;
        Ok(())
    }

    /// Current holder returns the ticket. SOL face value, or the policy share,
    /// leaves the escrow for the original payer. Card refunds stay off chain.
    pub fn return_ticket(mut ctx: Context<ReturnTicket>) -> Result<()> {
        settle_return(&mut ctx, false)
    }

    /// Cancelled-show refund. Same escrow path, and the policy window does not apply.
    pub fn refund_ticket(mut ctx: Context<ReturnTicket>) -> Result<()> {
        require!(ctx.accounts.event.cancelled, TicketError::EventNotCancelled);
        settle_return(&mut ctx, true)
    }

    /// After the refund deadline, the artist may take what the escrow still holds.
    pub fn claim_escrow(ctx: Context<ClaimEscrow>) -> Result<()> {
        let event = &mut ctx.accounts.event;
        require!(!event.cancelled, TicketError::EventCancelled);
        require!(!event.escrow_claimed, TicketError::EscrowClaimed);
        let now = Clock::get()?.unix_timestamp;
        require!(now > event.partial_refund_until, TicketError::RefundStillOpen);
        require_keys_eq!(ctx.accounts.escrow.event, event.key(), TicketError::WrongEvent);

        let escrow_info = ctx.accounts.escrow.to_account_info();
        let rent = Rent::get()?.minimum_balance(escrow_info.data_len());
        let available = escrow_info.lamports().saturating_sub(rent);
        if available > 0 {
            let mut venue_share = available
                .saturating_mul(event.venue_bps as u64)
                / 10_000;
            let mut promoter_share = available
                .saturating_mul(event.promoter_bps as u64)
                / 10_000;
            let mut artist_share = available
                .saturating_sub(venue_share)
                .saturating_sub(promoter_share);
            let payout_key = ctx.accounts.payout.key();
            let venue_key = ctx.accounts.venue_payout.key();
            let promoter_key = ctx.accounts.promoter_payout.key();
            if venue_key == payout_key {
                artist_share = artist_share.saturating_add(venue_share);
                venue_share = 0;
            }
            if promoter_key == payout_key {
                artist_share = artist_share.saturating_add(promoter_share);
                promoter_share = 0;
            } else if promoter_key == venue_key {
                venue_share = venue_share.saturating_add(promoter_share);
                promoter_share = 0;
            }
            **escrow_info.try_borrow_mut_lamports()? -= available;
            if artist_share > 0 {
                **ctx.accounts.payout.to_account_info().try_borrow_mut_lamports()? += artist_share;
            }
            if venue_share > 0 {
                **ctx.accounts.venue_payout.to_account_info().try_borrow_mut_lamports()? += venue_share;
            }
            if promoter_share > 0 {
                **ctx.accounts.promoter_payout.to_account_info().try_borrow_mut_lamports()? += promoter_share;
            }
        }
        event.escrow_claimed = true;
        Ok(())
    }
}

fn refund_lamports(event: &Event, ticket: &Ticket, now: i64, cancelled_path: bool) -> Result<u64> {
    if event.cancelled || cancelled_path {
        return Ok(ticket.face_paid_lamports);
    }
    require!(now < event.ends_at, TicketError::EventOver);
    if now <= event.full_refund_until {
        return Ok(ticket.face_paid_lamports);
    }
    if now <= event.partial_refund_until {
        return Ok(ticket
            .face_paid_lamports
            .checked_mul(event.partial_refund_bps as u64)
            .ok_or(TicketError::MathOverflow)?
            / 10_000);
    }
    err!(TicketError::RefundClosed)
}

fn settle_return(ctx: &mut Context<ReturnTicket>, cancelled_path: bool) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let event = &ctx.accounts.event;
    let ticket = &ctx.accounts.ticket;
    require_keys_eq!(ticket.owner, ctx.accounts.holder.key(), TicketError::Unauthorized);
    require_keys_eq!(ticket.payer, ctx.accounts.payer.key(), TicketError::WrongPayer);
    require_keys_eq!(ctx.accounts.escrow.event, event.key(), TicketError::WrongEvent);
    require!(ticket.status != STATUS_VOID, TicketError::AlreadyRefunded);
    let cancelled = event.cancelled || cancelled_path;
    if !cancelled {
        require!(
            ticket.status != STATUS_IN_VENUE && ticket.status != STATUS_OUT_ON_PASS && ticket.status != STATUS_PUNCHED,
            TicketError::InsideVenue
        );
        require!(
            ticket.status == STATUS_ACTIVE || ticket.status == STATUS_LISTED,
            TicketError::TicketNotTransferable
        );
    }

    let refund = refund_lamports(event, ticket, now, cancelled_path)?;
    if ticket.paid_with_sol && refund > 0 {
        let escrow_info = ctx.accounts.escrow.to_account_info();
        let rent = Rent::get()?.minimum_balance(escrow_info.data_len());
        require!(
            escrow_info.lamports().saturating_sub(rent) >= refund,
            TicketError::EscrowUnderfunded
        );
        **escrow_info.try_borrow_mut_lamports()? -= refund;
        **ctx.accounts.payer.to_account_info().try_borrow_mut_lamports()? += refund;
    }

    let event = &mut ctx.accounts.event;
    if ticket.kind == KIND_SEAT || ticket.kind == KIND_GA {
        event.seats_sold = event.seats_sold.saturating_sub(1);
    }
    let wallet = &mut ctx.accounts.wallet_tally;
    if wallet.count > 0 {
        wallet.count -= 1;
    }
    let identity = &mut ctx.accounts.identity_tally;
    if identity.count > 0 {
        identity.count -= 1;
    }
    Ok(())
}

fn event_over(event: &Event, now: i64) -> bool {
    now >= event.ends_at.saturating_add(event.grace_secs)
}

fn require_transfer_open(event: &Event, ticket: &Ticket, now: i64) -> Result<()> {
    if event.transfers_unlocked || event_over(event, now) {
        return Ok(());
    }
    require!(
        ticket.status != STATUS_IN_VENUE && ticket.status != STATUS_OUT_ON_PASS,
        TicketError::InsideVenue
    );
    if event.door_lock_secs > 0 {
        require!(
            now < event.doors_at.saturating_sub(event.door_lock_secs),
            TicketError::DoorLock
        );
    }
    require!(now >= event.transfer_opens_at, TicketError::TransferWindowClosed);
    require!(now <= event.transfer_closes_at, TicketError::TransferWindowClosed);
    Ok(())
}

fn require_transferable(event: &Event, ticket: &Ticket, now: i64) -> Result<()> {
    let released = event.transfers_unlocked || event_over(event, now);
    let held_inside = ticket.status == STATUS_IN_VENUE || ticket.status == STATUS_OUT_ON_PASS;
    if held_inside && !released {
        return err!(TicketError::InsideVenue);
    }
    let open_status = ticket.status == STATUS_ACTIVE || ticket.status == STATUS_LISTED;
    require!(open_status || (released && held_inside), TicketError::TicketNotTransferable);
    require_transfer_open(event, ticket, now)
}

fn require_gate(gate: &GateStaff, event: &Account<Event>, staff: &Signer) -> Result<()> {
    require!(gate.active, TicketError::GateInactive);
    require_keys_eq!(gate.event, event.key(), TicketError::Unauthorized);
    require_keys_eq!(gate.staff, staff.key(), TicketError::Unauthorized);
    Ok(())
}

fn resale_cap(event: &Event, face: u64) -> Result<u64> {
    match event.resale_mode {
        RESALE_OPEN => Ok(u64::MAX),
        RESALE_FACE => Ok(face),
        RESALE_CAP => {
            let bps = if event.resale_cap_bps == 0 {
                10_000
            } else {
                event.resale_cap_bps as u64
            };
            Ok(face
                .checked_mul(bps)
                .ok_or(TicketError::MathOverflow)?
                / 10_000)
        }
        RESALE_LOCKED => Ok(0),
        _ => err!(TicketError::BadRule),
    }
}

fn mint_inner(
    event: &mut Account<Event>,
    ticket: &mut Account<Ticket>,
    wallet_tally: &mut Account<Tally>,
    identity_tally: &mut Account<Tally>,
    buyer: Pubkey,
    args: MintArgs,
    ticket_bump: u8,
    wallet_bump: u8,
    identity_bump: u8,
    buyer_paid: bool,
) -> Result<()> {
    require!(!event.cancelled, TicketError::EventCancelled);
    require!(args.seat_label.len() <= 16, TicketError::NameTooLong);
    require!(args.kind <= KIND_UPGRADE, TicketError::BadRule);
    require!(args.seat_index < event.seats_total, TicketError::UnknownSeat);
    require!(
        event.seats_sold < event.seats_total,
        TicketError::SoldOut
    );

    if wallet_tally.count == 0 && wallet_tally.subject == Pubkey::default() {
        wallet_tally.event = event.key();
        wallet_tally.subject = buyer;
        wallet_tally.bump = wallet_bump;
    }
    if identity_tally.count == 0 && identity_tally.subject == Pubkey::default() {
        identity_tally.event = event.key();
        identity_tally.identity_hash = args.identity_hash;
        identity_tally.bump = identity_bump;
    }

    // Passes and upgrades do not consume the fan purchase limit.
    if args.kind == KIND_SEAT || args.kind == KIND_GA {
        require!(
            wallet_tally.count < event.max_per_wallet,
            TicketError::WalletLimit
        );
        require!(
            identity_tally.count < event.max_per_identity,
            TicketError::IdentityLimit
        );
        wallet_tally.count = wallet_tally
            .count
            .checked_add(1)
            .ok_or(TicketError::MathOverflow)?;
        identity_tally.count = identity_tally
            .count
            .checked_add(1)
            .ok_or(TicketError::MathOverflow)?;
        event.seats_sold = event
            .seats_sold
            .checked_add(1)
            .ok_or(TicketError::MathOverflow)?;
    }

    ticket.event = event.key();
    ticket.owner = buyer;
    ticket.seat_index = args.seat_index;
    ticket.seat_label = args.seat_label;
    ticket.kind = args.kind;
    ticket.status = STATUS_ACTIVE;
    ticket.face_paid_lamports = if buyer_paid {
        event.face_price_lamports
    } else {
        args.face_paid_lamports
    };
    ticket.list_price_lamports = 0;
    ticket.identity_hash = args.identity_hash;
    ticket.punched_at = 0;
    ticket.punch_gate = Pubkey::default();
    ticket.entered_by = Pubkey::default();
    ticket.reentry_count = 0;
    ticket.payer = buyer;
    ticket.paid_with_sol = buyer_paid;
    ticket.bump = ticket_bump;
    Ok(())
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct SetGateRulesArgs {
    pub ends_at: i64,
    pub grace_secs: i64,
    pub door_lock_secs: i64,
    pub reentry_mode: u8,
    pub reentry_max: u8,
    pub reentry_cutoff: i64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct CreateEventArgs {
    pub event_id: u64,
    pub name: String,
    pub artist_name: String,
    pub venue_name: String,
    pub starts_at: i64,
    pub doors_at: i64,
    pub face_price_lamports: u64,
    pub max_per_wallet: u8,
    pub max_per_identity: u8,
    pub resale_mode: u8,
    pub resale_cap_bps: u16,
    pub royalty_bps: u16,
    pub transfer_opens_at: i64,
    pub transfer_closes_at: i64,
    pub sale_mode: u8,
    pub seats_total: u32,
    pub cosigner: Pubkey,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct SetRulesArgs {
    pub resale_mode: u8,
    pub resale_cap_bps: u16,
    pub royalty_bps: u16,
    pub transfer_opens_at: i64,
    pub transfer_closes_at: i64,
    pub max_per_wallet: u8,
    pub max_per_identity: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct SetRefundPolicyArgs {
    pub full_refund_until: i64,
    pub partial_refund_until: i64,
    pub partial_refund_bps: u16,
    pub fee_bearer: u8,
    pub cancel_fee_bearer: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct MintArgs {
    pub seat_index: u32,
    pub seat_label: String,
    pub kind: u8,
    pub identity_hash: [u8; 32],
    pub face_paid_lamports: u64,
}

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub treasury: Pubkey,
    pub protocol_fee_lamports: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Event {
    pub authority: Pubkey,
    pub payout: Pubkey,
    pub venue_payout: Pubkey,
    pub promoter_payout: Pubkey,
    pub artist_bps: u16,
    pub venue_bps: u16,
    pub promoter_bps: u16,
    pub cosigner: Pubkey,
    pub event_id: u64,
    #[max_len(48)]
    pub name: String,
    #[max_len(48)]
    pub artist_name: String,
    #[max_len(48)]
    pub venue_name: String,
    pub starts_at: i64,
    pub doors_at: i64,
    pub face_price_lamports: u64,
    pub max_per_wallet: u8,
    pub max_per_identity: u8,
    pub resale_mode: u8,
    pub resale_cap_bps: u16,
    pub royalty_bps: u16,
    pub transfer_opens_at: i64,
    pub transfer_closes_at: i64,
    pub sale_mode: u8,
    pub seats_total: u32,
    pub seats_sold: u32,
    pub cancelled: bool,
    pub ends_at: i64,
    pub grace_secs: i64,
    pub door_lock_secs: i64,
    pub reentry_mode: u8,
    pub reentry_max: u8,
    pub reentry_cutoff: i64,
    pub transfers_unlocked: bool,
    pub full_refund_until: i64,
    pub partial_refund_until: i64,
    pub partial_refund_bps: u16,
    pub fee_bearer: u8,
    pub cancel_fee_bearer: u8,
    pub escrow_claimed: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Ticket {
    pub event: Pubkey,
    pub owner: Pubkey,
    pub seat_index: u32,
    #[max_len(16)]
    pub seat_label: String,
    pub kind: u8,
    pub status: u8,
    pub face_paid_lamports: u64,
    pub list_price_lamports: u64,
    pub identity_hash: [u8; 32],
    pub punched_at: i64,
    pub punch_gate: Pubkey,
    pub entered_by: Pubkey,
    pub reentry_count: u8,
    pub payer: Pubkey,
    pub paid_with_sol: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Escrow {
    pub event: Pubkey,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Tally {
    pub event: Pubkey,
    pub subject: Pubkey,
    pub identity_hash: [u8; 32],
    pub count: u8,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct GateStaff {
    pub event: Pubkey,
    pub staff: Pubkey,
    pub active: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct DrawEntry {
    pub event: Pubkey,
    pub entrant: Pubkey,
    pub identity_hash: [u8; 32],
    pub awarded: bool,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(
        init,
        payer = admin,
        space = 8 + Config::INIT_SPACE,
        seeds = [b"config"],
        bump
    )]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub admin: Signer<'info>,
    /// CHECK: treasury receives the dust protocol fee.
    pub treasury: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(args: CreateEventArgs)]
pub struct CreateEvent<'info> {
    #[account(
        init,
        payer = authority,
        space = 8 + Event::INIT_SPACE,
        seeds = [b"event", authority.key().as_ref(), &args.event_id.to_le_bytes()],
        bump
    )]
    pub event: Account<'info, Event>,
    #[account(mut)]
    pub authority: Signer<'info>,
    /// CHECK: artist payout wallet.
    pub payout: UncheckedAccount<'info>,
    /// CHECK: venue payout wallet.
    pub venue_payout: UncheckedAccount<'info>,
    /// CHECK: promoter payout wallet.
    pub promoter_payout: UncheckedAccount<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + Escrow::INIT_SPACE,
        seeds = [b"escrow", event.key().as_ref()],
        bump
    )]
    pub escrow: Account<'info, Escrow>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AuthEvent<'info> {
    #[account(mut, has_one = authority)]
    pub event: Account<'info, Event>,
    pub authority: Signer<'info>,
}

#[derive(Accounts)]
pub struct AssignGate<'info> {
    #[account(has_one = authority)]
    pub event: Account<'info, Event>,
    #[account(mut)]
    pub authority: Signer<'info>,
    /// CHECK: gate staff wallet being authorized.
    pub staff: UncheckedAccount<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + GateStaff::INIT_SPACE,
        seeds = [b"gate", event.key().as_ref(), staff.key().as_ref()],
        bump
    )]
    pub gate: Account<'info, GateStaff>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(args: MintArgs)]
pub struct MintTicket<'info> {
    #[account(mut, has_one = authority)]
    pub event: Account<'info, Event>,
    #[account(mut)]
    pub authority: Signer<'info>,
    /// CHECK: ticket recipient.
    pub buyer: UncheckedAccount<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + Ticket::INIT_SPACE,
        seeds = [b"ticket", event.key().as_ref(), &args.seat_index.to_le_bytes()],
        bump
    )]
    pub ticket: Account<'info, Ticket>,
    #[account(
        init_if_needed,
        payer = authority,
        space = 8 + Tally::INIT_SPACE,
        seeds = [b"wallet", event.key().as_ref(), buyer.key().as_ref()],
        bump
    )]
    pub wallet_tally: Account<'info, Tally>,
    #[account(
        init_if_needed,
        payer = authority,
        space = 8 + Tally::INIT_SPACE,
        seeds = [b"identity", event.key().as_ref(), args.identity_hash.as_ref()],
        bump
    )]
    pub identity_tally: Account<'info, Tally>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(args: MintArgs)]
pub struct BuyWithSol<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub event: Account<'info, Event>,
    #[account(mut)]
    pub buyer: Signer<'info>,
    #[account(
        mut,
        seeds = [b"escrow", event.key().as_ref()],
        bump = escrow.bump
    )]
    pub escrow: Account<'info, Escrow>,
    /// CHECK: must match config.treasury.
    #[account(mut, address = config.treasury)]
    pub treasury: UncheckedAccount<'info>,
    #[account(
        init,
        payer = buyer,
        space = 8 + Ticket::INIT_SPACE,
        seeds = [b"ticket", event.key().as_ref(), &args.seat_index.to_le_bytes()],
        bump
    )]
    pub ticket: Account<'info, Ticket>,
    #[account(
        init_if_needed,
        payer = buyer,
        space = 8 + Tally::INIT_SPACE,
        seeds = [b"wallet", event.key().as_ref(), buyer.key().as_ref()],
        bump
    )]
    pub wallet_tally: Account<'info, Tally>,
    #[account(
        init_if_needed,
        payer = buyer,
        space = 8 + Tally::INIT_SPACE,
        seeds = [b"identity", event.key().as_ref(), args.identity_hash.as_ref()],
        bump
    )]
    pub identity_tally: Account<'info, Tally>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct EnterDraw<'info> {
    pub event: Account<'info, Event>,
    #[account(mut)]
    pub entrant: Signer<'info>,
    #[account(
        init,
        payer = entrant,
        space = 8 + DrawEntry::INIT_SPACE,
        seeds = [b"draw", event.key().as_ref(), entrant.key().as_ref()],
        bump
    )]
    pub entry: Account<'info, DrawEntry>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(args: MintArgs)]
pub struct AwardDraw<'info> {
    #[account(mut, has_one = authority)]
    pub event: Account<'info, Event>,
    #[account(mut)]
    pub authority: Signer<'info>,
    /// CHECK: winning entrant.
    pub buyer: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [b"draw", event.key().as_ref(), buyer.key().as_ref()],
        bump = entry.bump
    )]
    pub entry: Account<'info, DrawEntry>,
    #[account(
        init,
        payer = authority,
        space = 8 + Ticket::INIT_SPACE,
        seeds = [b"ticket", event.key().as_ref(), &args.seat_index.to_le_bytes()],
        bump
    )]
    pub ticket: Account<'info, Ticket>,
    #[account(
        init_if_needed,
        payer = authority,
        space = 8 + Tally::INIT_SPACE,
        seeds = [b"wallet", event.key().as_ref(), buyer.key().as_ref()],
        bump
    )]
    pub wallet_tally: Account<'info, Tally>,
    #[account(
        init_if_needed,
        payer = authority,
        space = 8 + Tally::INIT_SPACE,
        seeds = [b"identity", event.key().as_ref(), args.identity_hash.as_ref()],
        bump
    )]
    pub identity_tally: Account<'info, Tally>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct TransferTicket<'info> {
    pub event: Account<'info, Event>,
    #[account(mut, has_one = event)]
    pub ticket: Account<'info, Ticket>,
    pub owner: Signer<'info>,
    /// CHECK: recipient wallet.
    pub new_owner: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct ListResale<'info> {
    pub event: Account<'info, Event>,
    #[account(mut, has_one = event)]
    pub ticket: Account<'info, Ticket>,
    pub owner: Signer<'info>,
}

#[derive(Accounts)]
pub struct CancelListing<'info> {
    #[account(mut)]
    pub ticket: Account<'info, Ticket>,
    pub owner: Signer<'info>,
}

#[derive(Accounts)]
pub struct BuyResale<'info> {
    pub event: Account<'info, Event>,
    #[account(mut, has_one = event)]
    pub ticket: Account<'info, Ticket>,
    #[account(mut)]
    pub buyer: Signer<'info>,
    /// CHECK: current owner, receives the seller cut.
    #[account(mut, address = ticket.owner)]
    pub seller: UncheckedAccount<'info>,
    /// CHECK: artist royalty wallet.
    #[account(mut, address = event.payout)]
    pub payout: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Punch<'info> {
    pub event: Account<'info, Event>,
    #[account(mut, has_one = event)]
    pub ticket: Account<'info, Ticket>,
    #[account(
        seeds = [b"gate", event.key().as_ref(), staff.key().as_ref()],
        bump = gate.bump
    )]
    pub gate: Account<'info, GateStaff>,
    pub staff: Signer<'info>,
}

#[derive(Accounts)]
pub struct ReturnTicket<'info> {
    #[account(mut)]
    pub event: Account<'info, Event>,
    #[account(mut, has_one = event, close = holder)]
    pub ticket: Account<'info, Ticket>,
    #[account(mut)]
    pub holder: Signer<'info>,
    /// CHECK: original payer receives a SOL refund.
    #[account(mut)]
    pub payer: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [b"escrow", event.key().as_ref()],
        bump = escrow.bump
    )]
    pub escrow: Account<'info, Escrow>,
    #[account(
        init_if_needed,
        payer = holder,
        space = 8 + Tally::INIT_SPACE,
        seeds = [b"wallet", event.key().as_ref(), holder.key().as_ref()],
        bump
    )]
    pub wallet_tally: Account<'info, Tally>,
    #[account(
        mut,
        seeds = [b"identity", event.key().as_ref(), ticket.identity_hash.as_ref()],
        bump = identity_tally.bump
    )]
    pub identity_tally: Account<'info, Tally>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ClaimEscrow<'info> {
    #[account(mut, has_one = authority, has_one = payout, has_one = venue_payout, has_one = promoter_payout)]
    pub event: Account<'info, Event>,
    pub authority: Signer<'info>,
    /// CHECK: artist payout wallet named on the event.
    #[account(mut)]
    pub payout: UncheckedAccount<'info>,
    /// CHECK: venue payout wallet named on the event.
    #[account(mut)]
    pub venue_payout: UncheckedAccount<'info>,
    /// CHECK: promoter payout wallet named on the event.
    #[account(mut)]
    pub promoter_payout: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [b"escrow", event.key().as_ref()],
        bump = escrow.bump
    )]
    pub escrow: Account<'info, Escrow>,
}

#[error_code]
pub enum TicketError {
    #[msg("Protocol fee is capped so it stays dust, not a business model.")]
    FeeTooHigh,
    #[msg("Name is longer than the ledger allows.")]
    NameTooLong,
    #[msg("A limit must be at least one.")]
    BadLimit,
    #[msg("That rule is not one this program knows.")]
    BadRule,
    #[msg("Transfer window closes before it opens.")]
    BadWindow,
    #[msg("The second signer did not show up.")]
    CosignerRequired,
    #[msg("This wallet already holds its share of seats.")]
    WalletLimit,
    #[msg("This identity already holds its share of seats.")]
    IdentityLimit,
    #[msg("That seat is not on this map.")]
    UnknownSeat,
    #[msg("The room is sold out.")]
    SoldOut,
    #[msg("This sale is a drawing, not a footrace.")]
    DrawOnly,
    #[msg("This event is not a drawing.")]
    NotADraw,
    #[msg("That drawing entry was already awarded.")]
    AlreadyAwarded,
    #[msg("You do not hold this ticket.")]
    Unauthorized,
    #[msg("This ticket cannot move.")]
    TicketNotTransferable,
    #[msg("The artist locked transfers.")]
    TransferLocked,
    #[msg("Transfers are outside the window the artist set.")]
    TransferWindowClosed,
    #[msg("Backstage passes stay with the person they were handed to.")]
    PassNotTransferable,
    #[msg("Price must be greater than zero.")]
    BadPrice,
    #[msg("That price is above the artist's cap.")]
    PriceAboveCap,
    #[msg("This ticket is not listed.")]
    NotListed,
    #[msg("This ticket was already punched.")]
    AlreadyPunched,
    #[msg("This ticket is already inside. No pass-back.")]
    AlreadyInside,
    #[msg("This ticket is inside or out on a pass. It cannot move yet.")]
    InsideVenue,
    #[msg("Transfers are closed for the door window.")]
    DoorLock,
    #[msg("This ticket is not inside.")]
    NotInside,
    #[msg("This ticket is not out on a pass.")]
    NotOnPass,
    #[msg("Re-entry is closed.")]
    ReentryClosed,
    #[msg("This ticket has used its re-entries.")]
    ReentryLimit,
    #[msg("Re-entry is only for the wallet that walked in.")]
    WrongHolder,
    #[msg("This gate wallet is not on the door list.")]
    GateInactive,
    #[msg("That ticket is for a different room.")]
    WrongEvent,
    #[msg("The event was cancelled.")]
    EventCancelled,
    #[msg("Refunds wait until the event is cancelled.")]
    EventNotCancelled,
    #[msg("This ticket was already refunded.")]
    AlreadyRefunded,
    #[msg("The payout wallet cannot cover the refund.")]
    PayoutUnderfunded,
    #[msg("The escrow cannot cover the refund.")]
    EscrowUnderfunded,
    #[msg("The refund window for this show has closed.")]
    RefundClosed,
    #[msg("Returns close when the show ends.")]
    EventOver,
    #[msg("The escrow is still open for refunds.")]
    RefundStillOpen,
    #[msg("The artist already claimed the escrow.")]
    EscrowClaimed,
    #[msg("The refund goes back to the original payer.")]
    WrongPayer,
    #[msg("The numbers overflowed. Even serfs have limits.")]
    MathOverflow,
}
