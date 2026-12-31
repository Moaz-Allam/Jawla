-- Spec 0004 (`api` schema, owner decision 2026-10-09): every function in the exposed `api` schema is
-- on this list with exactly the roles that may execute it. A new function, or a grant to one more
-- role, fails here until the list is changed on purpose. `api` holds functions only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

select is(
  array(
    select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '): '
      || array_to_string(array(
        select r from unnest(array['anon', 'authenticated', 'service_role']) r
        where has_function_privilege(r, p.oid, 'execute')
      ), ',')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'api'
    order by 1
  ),
  array[
    'add_custom_offer_photo(p_offer_id uuid, p_path text, p_width integer, p_height integer): authenticated',
    'admin_approve_agency_without_checks(p_agency_id uuid): authenticated',
    'admin_bookings_on_cancelled_departures(): authenticated',
    'admin_cancel_booking(p_booking_id uuid, p_initiator text, p_reason text, p_full_refund boolean, p_expected_percent integer): authenticated',
    'admin_custom_request(p_request_id uuid): authenticated',
    'admin_custom_requests(p_status text, p_page integer): authenticated',
    'admin_customer_counts(): authenticated',
    'admin_decline_cancellation_request(p_request_id uuid, p_note text): authenticated',
    'admin_hide_review(p_review_id uuid, p_reason text): authenticated',
    'admin_hide_review_reply(p_review_id uuid, p_reason text): authenticated',
    'admin_promo_code_usage(): authenticated',
    'admin_remove_custom_offer(p_id uuid, p_reason text): authenticated',
    'admin_remove_custom_request(p_id uuid, p_reason text): authenticated',
    'admin_repeat_customers(p_from date, p_to date, p_agency_id uuid, p_destination_id uuid, p_trip_id uuid): authenticated',
    'admin_restore_review(p_review_id uuid): authenticated',
    'admin_restore_review_reply(p_review_id uuid): authenticated',
    'admin_review_stats(p_from date, p_to date, p_agency_id uuid, p_destination_id uuid, p_trip_id uuid): authenticated',
    'admin_reviews(p_filter text, p_booking_id uuid, p_limit integer, p_offset integer): authenticated',
    'admin_trip_departures(p_trip_id uuid): authenticated',
    'agency_bookings(p_view text, p_trip_id uuid, p_departure_id uuid, p_reference text, p_limit integer, p_offset integer): authenticated',
    'agency_custom_booked(p_request_id uuid): authenticated',
    'agency_custom_outcomes(): authenticated',
    'agency_custom_request(p_request_id uuid): authenticated',
    'agency_custom_requests(p_page integer, p_mine boolean): authenticated',
    'agency_custom_trips_on(): authenticated',
    'agency_departures(p_trip_id uuid, p_past boolean, p_departure_id uuid, p_limit integer, p_offset integer): authenticated',
    'agency_places(p_agency_id uuid): authenticated',
    'agency_profile(): authenticated',
    'agency_set_departure_seats(p_departure_id uuid, p_seats integer): authenticated',
    'agency_trips(): authenticated',
    'apply_custom_offer(p_user_id uuid, p_offer_id uuid, p_answers jsonb, p_page jsonb, p_fields jsonb, p_draft_version integer): service_role',
    'apply_fx_rates(p_rates jsonb, p_source_updated_at timestamp with time zone, p_source_next_update_at timestamp with time zone): service_role',
    'apply_payment_result(p_provider text, p_session_id text, p_payment_id uuid, p_paid boolean, p_failed_reason text, p_amount_piasters integer, p_currency text, p_payment_intent_id text, p_event_id text, p_event_type text, p_livemode boolean): service_role',
    'apply_refund_result(p_provider text, p_provider_refund_id text, p_payment_intent_id text, p_succeeded boolean, p_event_id text, p_event_type text, p_livemode boolean): service_role',
    'apply_trip_form(p_user_id uuid, p_trip_id uuid, p_answers jsonb, p_page jsonb, p_fields jsonb, p_publish boolean, p_draft_version timestamp with time zone): service_role',
    'cancel_my_custom_request(p_request_id uuid): authenticated',
    'checkout_apply_promo(p_booking_id uuid, p_code text): service_role',
    'checkout_cancel_hold(p_booking_id uuid): service_role',
    'checkout_claim_lookup(p_payment_id uuid, p_min_interval_seconds integer): service_role',
    'checkout_create_hold(p_departure_id uuid, p_adults integer, p_children integer, p_client_hash text, p_locale text, p_hold_minutes integer, p_cutoff_hours integer, p_max_travelers integer, p_max_active_holds integer, p_commission_bps integer, p_free_cancellation_hours integer, p_analytics_id text): service_role',
    'checkout_mark_email_sent(p_booking_id uuid, p_kind text): service_role',
    'checkout_payment_failed(p_payment_id uuid, p_reason text): service_role',
    'checkout_payment_session(p_payment_id uuid, p_session_id text, p_checkout_url text): service_role',
    'checkout_remove_promo(p_booking_id uuid): service_role',
    'checkout_save_details(p_booking_id uuid, p_email text, p_phone text, p_nationality text, p_travelers jsonb): service_role',
    'checkout_set_add_ons(p_booking_id uuid, p_keys text[], p_joins_by text, p_hotel_name text, p_city text): service_role',
    'checkout_start_payment(p_booking_id uuid, p_provider text, p_max_attempts integer, p_hold_minutes integer, p_min_window_minutes integer): service_role',
    'clear_staff_sign_in_lock(p_email_hash text): service_role',
    'confirm_media_upload(p_name text, p_content_type text, p_byte_size bigint): service_role',
    'consume_rate_limit(p_key text, p_max integer, p_window_seconds integer): service_role',
    'create_custom_request(p_trip_date date, p_flexible boolean, p_city text, p_nights integer, p_group_type text, p_adults integer, p_child_ages integer[], p_activities text[], p_own_activities text[], p_stay text, p_budget_amount integer, p_budget_currency text, p_destination_ids uuid[], p_locale text): authenticated',
    'create_recovery_codes(): authenticated',
    'custom_agency_email(p_agency_id uuid): service_role',
    'custom_agency_email_next(p_request_id uuid, p_daily integer): service_role',
    'custom_agency_emailed(p_agency_id uuid, p_request_ids uuid[], p_result text): service_role',
    'custom_offer_checkout(p_user_id uuid, p_offer_id uuid, p_version integer, p_client_hash text, p_locale text, p_hold_minutes integer, p_cutoff_hours integer, p_max_active_holds integer, p_commission_bps integer, p_free_cancellation_hours integer, p_analytics_id text): service_role',
    'custom_offers_email_next(p_request_id uuid, p_daily integer): service_role',
    'custom_offers_emailed(p_request_id uuid, p_offers jsonb, p_result text): service_role',
    'custom_request_finish(p_booking_id uuid): service_role',
    'custom_request_options(): authenticated',
    'custom_trip_of_booking(p_booking_id uuid): service_role',
    'custom_trips_test_agency(): authenticated',
    'delete_my_account(): authenticated',
    'delete_review_by_account(p_user_id uuid, p_reference text): service_role',
    'delete_review_by_token(p_booking_id uuid, p_via text): service_role',
    'delete_review_reply(p_review_id uuid): authenticated',
    'due_review_requests(p_limit integer): service_role',
    'end_my_other_sessions(): authenticated',
    'end_user_sessions(p_user_id uuid): service_role',
    'extend_my_custom_request(p_request_id uuid): authenticated',
    'forget_saved_card(p_card_id uuid, p_user_id uuid): service_role',
    'is_known_staff_device(p_email text, p_device text): service_role',
    'is_tourist_email(p_email text): service_role',
    'keep_paid_card(p_payment_id uuid, p_method_id text, p_brand text, p_last4 text, p_exp_month integer, p_exp_year integer): service_role',
    'mark_review_request_sent(p_booking_id uuid): service_role',
    'my_agency_reviews(p_unreplied boolean, p_limit integer, p_offset integer): authenticated',
    'my_agency_unreplied_review_count(): authenticated',
    'my_booking_access(p_reference text): authenticated',
    'my_bookings(): authenticated',
    'my_custom_request(): authenticated',
    'my_details(): authenticated',
    'my_reviewable_bookings(): authenticated',
    'my_saved_cards(): authenticated',
    'my_tourist_email(): authenticated',
    'note_staff_device(p_device text): authenticated',
    'order_custom_offer_photos(p_offer_id uuid, p_photo_ids uuid[]): authenticated',
    'payment_saves_card(p_payment_id uuid, p_user_id uuid): service_role',
    'payout_details(p_agency_id uuid, p_history boolean): authenticated',
    'rate_limit_retry_after(p_key text, p_max integer, p_window_seconds integer): service_role',
    'ratings_of_agencies(p_agency_ids uuid[]): anon,authenticated,service_role',
    'record_password_reset(p_user_id uuid): service_role',
    'record_tourist_password(p_user_id uuid, p_change text): service_role',
    'record_two_step_enrolled(): authenticated',
    'record_two_step_reset(p_user_id uuid, p_factors_removed integer, p_sessions_ended integer): service_role',
    'recovery_codes_left(): authenticated',
    'refund_request_failed(p_refund_id uuid): service_role',
    'refund_requested(p_refund_id uuid, p_provider_refund_id text): service_role',
    'release_custom_media(): service_role',
    'release_media_files(p_names text[]): authenticated',
    'release_media_folder(p_trip_id uuid): service_role',
    'release_stale_media_uploads(): authenticated',
    'remove_custom_offer_photo(p_offer_id uuid, p_photo_id uuid): authenticated',
    'request_cancellation_by_account(p_user_id uuid, p_reference text, p_reason text): service_role',
    'request_cancellation_by_token(p_booking_id uuid, p_via text, p_reason text): service_role',
    'reserve_media_upload(p_name text, p_content_type text, p_byte_size bigint): authenticated',
    'review_booking_reference(p_review_id uuid): service_role',
    'review_for_booking(p_booking_id uuid): service_role',
    'reviews_of_agency(p_agency_id uuid, p_limit integer, p_offset integer): anon,authenticated,service_role',
    'save_agency_payout_details(p_user_id uuid, p_method text, p_provider text, p_account_name text, p_account text): service_role',
    'save_custom_offer_draft(p_request_id uuid, p_answers jsonb, p_draft_version integer): authenticated',
    'save_my_agency_places(p_destination_ids uuid[]): authenticated',
    'save_my_details(p_full_name text, p_phone text, p_nationality text): authenticated',
    'save_review_by_account(p_user_id uuid, p_reference text, p_rating integer, p_comment text): service_role',
    'save_review_by_token(p_booking_id uuid, p_via text, p_rating integer, p_comment text): service_role',
    'save_review_reply(p_review_id uuid, p_body text): authenticated',
    'saved_card_reference(p_card_id uuid, p_user_id uuid): service_role',
    'trip_departures(p_trip_id uuid, p_cutoff_hours integer): anon,authenticated',
    'trip_last_changes(): anon',
    'trip_price_ranges(p_cutoff_hours integer): anon',
    'trip_ratings(p_trip_ids uuid[]): anon,authenticated,service_role',
    'trip_reviews(p_trip_id uuid, p_limit integer, p_offset integer): anon,authenticated,service_role',
    'trips_next_departures(p_trip_ids uuid[], p_cutoff_hours integer): anon',
    'turn_off_two_step(): authenticated',
    'use_booking_sign_in_link(p_booking_id uuid, p_expires_at timestamp with time zone): service_role',
    'use_recovery_code(p_code text): authenticated',
    'withdraw_custom_offer(p_offer_id uuid): authenticated'
  ],
  'every api function and who may execute it is on the reviewed list'
);

select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'api' and has_function_privilege('public', p.oid, 'execute') $$,
  'no api function is executable by PUBLIC'
);

select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'api' and not coalesce(p.proconfig, '{}') @> array['search_path=""'] $$,
  'every api function pins an empty search_path'
);

select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'api' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S') $$,
  'the api schema holds no tables, views, or sequences'
);

select ok(
  has_schema_privilege('anon', 'api', 'usage') and not has_schema_privilege('anon', 'api', 'create'),
  'anon may use the api schema but never create in it'
);

select * from finish();
rollback;
