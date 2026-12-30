
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "api": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "add_custom_offer_photo":
{ Args: { "p_height": number,"p_offer_id": string,"p_path": string,"p_width": number }; Returns: Json
                           },
"admin_approve_agency_without_checks":
{ Args: { "p_agency_id": string }; Returns: undefined
                           },
"admin_bookings_on_cancelled_departures":
{ Args: Record<PropertyKey, never>; Returns: {
              "agency_name": string,"departs_at": string,"id": string,"reference": string,"trip_title": string
            }[]
                           },
"admin_cancel_booking":
{ Args: { "p_booking_id": string,"p_expected_percent": number,"p_full_refund": boolean,"p_initiator": string,"p_reason": string }; Returns: {
              "already_refunded": boolean,"outcome": string,"refund_id": string,"refund_percent": number,"refunded_after_payout": boolean
            }[]
                           },
"admin_custom_request":
{ Args: { "p_request_id": string }; Returns: {
              "activities": Json,"adults": number,"agencies": Json,"booking_reference": string,"budget_amount": number,"budget_currency": string,"child_ages": (number)[],"city": string,"closed_at": string,"closes_at": string,"created_at": string,"customer_email": string,"flexible": boolean,"group_type": string,"nights": number,"offers": Json,"own_activities": (string)[],"places": Json,"request_id": string,"status": string,"stay": string,"trip_date": string
            }[]
                           },
"admin_custom_requests":
{ Args: { "p_page"?: number,"p_status"?: string }; Returns: {
              "adults": number,"agency_count": number,"booking_reference": string,"children": number,"closed_at": string,"closes_at": string,"created_at": string,"customer_email": string,"draft_count": number,"group_type": string,"nights": number,"places": Json,"request_id": string,"sent_count": number,"status": string,"total_count": number,"trip_date": string
            }[]
                           },
"admin_customer_counts":
{ Args: Record<PropertyKey, never>; Returns: {
              "paid": number,"paid_without_account": number,"signed_up": number
            }[]
                           },
"admin_decline_cancellation_request":
{ Args: { "p_note": string,"p_request_id": string }; Returns: undefined
                           },
"admin_hide_review":
{ Args: { "p_reason": string,"p_review_id": string }; Returns: undefined
                           },
"admin_hide_review_reply":
{ Args: { "p_reason": string,"p_review_id": string }; Returns: undefined
                           },
"admin_promo_code_usage":
{ Args: Record<PropertyKey, never>; Returns: {
              "carried": boolean,"discount_piasters": number,"ever_paid": boolean,"held": number,"promo_code_id": string,"used": number
            }[]
                           },
"admin_remove_custom_offer":
{ Args: { "p_id": string,"p_reason": string }; Returns: undefined
                           },
"admin_remove_custom_request":
{ Args: { "p_id": string,"p_reason": string }; Returns: undefined
                           },
"admin_repeat_customers":
{ Args: { "p_agency_id"?: string,"p_destination_id"?: string,"p_from": string,"p_to": string,"p_trip_id"?: string }; Returns: {
              "customers": number,"repeat_customers": number
            }[]
                           },
"admin_restore_review":
{ Args: { "p_review_id": string }; Returns: undefined
                           },
"admin_restore_review_reply":
{ Args: { "p_review_id": string }; Returns: undefined
                           },
"admin_review_stats":
{ Args: { "p_agency_id"?: string,"p_destination_id"?: string,"p_from": string,"p_to": string,"p_trip_id"?: string }; Returns: {
              "month": string,"rating": number,"reviews": number
            }[]
                           },
"admin_reviews":
{ Args: { "p_booking_id"?: string,"p_filter"?: string,"p_limit"?: number,"p_offset"?: number }; Returns: {
              "agency_name": string,"booking_id": string,"comment": string,"created_at": string,"edited_at": string,"hidden_at": string,"hidden_reason": string,"id": string,"locale": string,"rating": number,"reference": string,"reply_body": string,"reply_created_at": string,"reply_edited_at": string,"reply_hidden_reason": string,"reply_status": string,"reviewer_name": string,"status": string,"total_count": number,"trip_month": string,"trip_title": string,"via": string
            }[]
                           },
"admin_trip_departures":
{ Args: { "p_trip_id": string }; Returns: {
              "adult_price_piasters": number,"allocated_seats": number,"available_seats": number,"cancelled_at": string,"child_price_piasters": number,"confirmed_seats": number,"departed": boolean,"departs_at": string,"held_seats": number,"id": string,"status": string
            }[]
                           },
"agency_bookings":
{ Args: { "p_departure_id"?: string,"p_limit"?: number,"p_offset"?: number,"p_reference"?: string,"p_trip_id"?: string,"p_view"?: string }; Returns: {
              "add_ons": Json,"adults": number,"cancelled_at": string,"children": number,"confirmed_at": string,"custom_request_id": string,"departs_at": string,"departure_id": string,"hotel_name": string,"joins_by": string,"lead_name": string,"lead_phone": string,"reference": string,"status": string,"total_count": number,"trip_id": string,"trip_title": string
            }[]
                           },
"agency_custom_booked":
{ Args: { "p_request_id"?: string }; Returns: {
              "adults": number,"children": number,"departs_at": string,"reference": string,"request_id": string,"status": string,"title": string,"title_ar": string,"total_piasters": number,"trip": Json
            }[]
                           },
"agency_custom_outcomes":
{ Args: Record<PropertyKey, never>; Returns: {
              "nights": number,"outcome": string,"places": Json,"request_id": string,"trip_date": string
            }[]
                           },
"agency_custom_request":
{ Args: { "p_request_id": string }; Returns: {
              "activities": Json,"adults": number,"budget_amount": number,"budget_currency": string,"child_ages": (number)[],"city": string,"closes_at": string,"draft_answers": Json,"draft_version": number,"flexible": boolean,"group_type": string,"named_places": (string)[],"nights": number,"offer_date": string,"offer_dates": (string)[],"offer_id": string,"offer_places": (string)[],"offer_status": string,"offer_total_piasters": number,"offer_version": number,"own_activities": (string)[],"photos": Json,"places": Json,"request_id": string,"sent_answers": Json,"stay": string,"trip_date": string
            }[]
                           },
"agency_custom_requests":
{ Args: { "p_mine"?: boolean,"p_page"?: number }; Returns: {
              "activities": Json,"adults": number,"budget_amount": number,"budget_currency": string,"child_ages": (number)[],"city": string,"closes_at": string,"flexible": boolean,"group_type": string,"nights": number,"offer_date": string,"offer_status": string,"offer_total_piasters": number,"own_activities": (string)[],"places": Json,"request_id": string,"stay": string,"total_count": number,"trip_date": string
            }[]
                           },
"agency_custom_trips_on":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"agency_departures":
{ Args: { "p_departure_id"?: string,"p_limit"?: number,"p_offset"?: number,"p_past"?: boolean,"p_trip_id"?: string }; Returns: {
              "allocated_seats": number,"available_seats": number,"booking_count": number,"confirmed_seats": number,"custom_request_id": string,"departed": boolean,"departs_at": string,"held_seats": number,"id": string,"status": string,"total_count": number,"trip_id": string,"trip_title": string
            }[]
                           },
"agency_places":
{ Args: { "p_agency_id"?: string }; Returns: {
              "added": boolean,"destination_id": string,"from_trips": boolean,"name": string,"name_ar": string
            }[]
                           },
"agency_profile":
{ Args: Record<PropertyKey, never>; Returns: {
              "contact_person": string,"email": string,"founded_year": number,"logo_path": string,"name": string,"name_ar": string,"office_area": string,"phone": string,"tagline": string,"whatsapp": string
            }[]
                           },
"agency_set_departure_seats":
{ Args: { "p_departure_id": string,"p_seats": number }; Returns: {
              "allocated": number,"available": number,"confirmed": number,"held": number
            }[]
                           },
"agency_trips":
{ Args: Record<PropertyKey, never>; Returns: {
              "child_max_age": number,"child_price_per_person_piasters": number,"destination_name": string,"id": string,"next_departs_at": string,"price_per_person_piasters": number,"slug": string,"status": string,"title": string
            }[]
                           },
"apply_custom_offer":
{ Args: { "p_answers": Json,"p_draft_version": number,"p_fields": Json,"p_offer_id": string,"p_page": Json,"p_user_id": string }; Returns: number
                           },
"apply_fx_rates":
{ Args: { "p_rates": Json,"p_source_next_update_at": string,"p_source_updated_at": string }; Returns: string
                           },
"apply_payment_result":
{ Args: { "p_amount_piasters": number,"p_currency": string,"p_event_id": string,"p_event_type": string,"p_failed_reason": string,"p_livemode": boolean,"p_paid": boolean,"p_payment_id": string,"p_payment_intent_id": string,"p_provider": string,"p_session_id": string }; Returns: {
              "booking_id": string,"email_confirmation_due": boolean,"email_ops_due": boolean,"email_refund_due": boolean,"newly_confirmed": boolean,"outcome": string,"payment_id": string,"reason": string,"refund_id": string,"trip_hidden": boolean
            }[]
                           },
"apply_refund_result":
{ Args: { "p_event_id": string,"p_event_type": string,"p_livemode": boolean,"p_payment_intent_id": string,"p_provider": string,"p_provider_refund_id": string,"p_succeeded": boolean }; Returns: {
              "booking_id": string,"outcome": string,"refund_id": string
            }[]
                           },
"apply_trip_form":
{ Args: { "p_answers": Json,"p_draft_version"?: string,"p_fields": Json,"p_page": Json,"p_publish": boolean,"p_trip_id": string,"p_user_id": string }; Returns: Json
                           },
"cancel_my_custom_request":
{ Args: { "p_request_id": string }; Returns: undefined
                           },
"checkout_apply_promo":
{ Args: { "p_booking_id": string,"p_code": string }; Returns: {
              "discount_piasters": number,"ends_at": string,"promo_code": string,"promo_percent": number,"total_piasters": number
            }[]
                           },
"checkout_cancel_hold":
{ Args: { "p_booking_id": string }; Returns: boolean
                           },
"checkout_claim_lookup":
{ Args: { "p_min_interval_seconds": number,"p_payment_id": string }; Returns: boolean
                           },
"checkout_create_hold":
{ Args: { "p_adults": number,"p_analytics_id"?: string,"p_children": number,"p_client_hash": string,"p_commission_bps": number,"p_cutoff_hours": number,"p_departure_id": string,"p_free_cancellation_hours": number,"p_hold_minutes": number,"p_locale": string,"p_max_active_holds": number,"p_max_travelers": number }; Returns: {
              "booking_id": string,"booking_reference": string,"expires_at": string
            }[]
                           },
"checkout_mark_email_sent":
{ Args: { "p_booking_id": string,"p_kind": string }; Returns: undefined
                           },
"checkout_payment_failed":
{ Args: { "p_payment_id": string,"p_reason": string }; Returns: boolean
                           },
"checkout_payment_session":
{ Args: { "p_checkout_url": string,"p_payment_id": string,"p_session_id": string }; Returns: string
                           },
"checkout_remove_promo":
{ Args: { "p_booking_id": string }; Returns: boolean
                           },
"checkout_save_details":
{ Args: { "p_booking_id": string,"p_email": string,"p_nationality": string,"p_phone": string,"p_travelers": Json }; Returns: undefined
                           },
"checkout_set_add_ons":
{ Args: { "p_booking_id": string,"p_hotel_name"?: string,"p_joins_by"?: string,"p_keys": (string)[] }; Returns: {
              "add_ons_piasters": number,"discount_piasters": number,"total_piasters": number
            }[]
                           },
"checkout_start_payment":
{ Args: { "p_booking_id": string,"p_hold_minutes": number,"p_max_attempts": number,"p_min_window_minutes": number,"p_provider": string }; Returns: {
              "amount_piasters": number,"currency": string,"hold_expires_at": string,"payment_id": string
            }[]
                           },
"clear_staff_sign_in_lock":
{ Args: { "p_email_hash": string }; Returns: number
                           },
"confirm_media_upload":
{ Args: { "p_byte_size": number,"p_content_type": string,"p_name": string }; Returns: undefined
                           },
"consume_rate_limit":
{ Args: { "p_key": string,"p_max": number,"p_window_seconds": number }; Returns: number
                           },
"create_custom_request":
{ Args: { "p_activities": (string)[],"p_adults": number,"p_budget_amount": number,"p_budget_currency": string,"p_child_ages": (number)[],"p_city": string,"p_destination_ids": (string)[],"p_flexible": boolean,"p_group_type": string,"p_locale": string,"p_nights": number,"p_own_activities": (string)[],"p_stay": string,"p_trip_date": string }; Returns: {
              "agency_count": number,"request_id": string
            }[]
                           },
"create_recovery_codes":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"custom_agency_email":
{ Args: { "p_agency_id": string }; Returns: string
                           },
"custom_agency_email_next":
{ Args: { "p_daily": number,"p_request_id": string }; Returns: {
              "agency_id": string,"email": string,"requests": Json
            }[]
                           },
"custom_agency_emailed":
{ Args: { "p_agency_id": string,"p_request_ids": (string)[],"p_result": string }; Returns: undefined
                           },
"custom_offer_checkout":
{ Args: { "p_analytics_id"?: string,"p_client_hash": string,"p_commission_bps": number,"p_cutoff_hours": number,"p_free_cancellation_hours": number,"p_hold_minutes": number,"p_locale": string,"p_max_active_holds": number,"p_offer_id": string,"p_user_id": string,"p_version": number }; Returns: {
              "booking_id": string,"booking_reference": string,"expires_at": string
            }[]
                           },
"custom_offers_email_next":
{ Args: { "p_daily": number,"p_request_id": string }; Returns: {
              "email": string,"locale": string,"offers": Json,"request_id": string
            }[]
                           },
"custom_offers_emailed":
{ Args: { "p_offers": Json,"p_request_id": string,"p_result": string }; Returns: undefined
                           },
"custom_request_finish":
{ Args: { "p_booking_id": string }; Returns: boolean
                           },
"custom_request_options":
{ Args: Record<PropertyKey, never>; Returns: {
              "activities": Json,"places": Json
            }[]
                           },
"custom_trip_of_booking":
{ Args: { "p_booking_id": string }; Returns: Json
                           },
"custom_trips_test_agency":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"delete_my_account":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"delete_review_by_account":
{ Args: { "p_reference": string,"p_user_id": string }; Returns: undefined
                           },
"delete_review_by_token":
{ Args: { "p_booking_id": string,"p_via": string }; Returns: undefined
                           },
"delete_review_reply":
{ Args: { "p_review_id": string }; Returns: undefined
                           },
"due_review_requests":
{ Args: { "p_limit": number }; Returns: {
              "booking_id": string,"lead_email": string,"locale": string,"reference": string,"token_version": number,"trip_title": string,"trip_title_ar": string
            }[]
                           },
"end_my_other_sessions":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"end_user_sessions":
{ Args: { "p_user_id": string }; Returns: number
                           },
"extend_my_custom_request":
{ Args: { "p_request_id": string }; Returns: string
                           },
"forget_saved_card":
{ Args: { "p_card_id": string,"p_user_id": string }; Returns: boolean
                           },
"is_known_staff_device":
{ Args: { "p_device": string,"p_email": string }; Returns: boolean
                           },
"is_tourist_email":
{ Args: { "p_email": string }; Returns: boolean
                           },
"keep_paid_card":
{ Args: { "p_brand": string,"p_exp_month": number,"p_exp_year": number,"p_last4": string,"p_method_id": string,"p_payment_id": string }; Returns: boolean
                           },
"mark_review_request_sent":
{ Args: { "p_booking_id": string }; Returns: boolean
                           },
"my_agency_reviews":
{ Args: { "p_limit"?: number,"p_offset"?: number,"p_unreplied"?: boolean }; Returns: {
              "comment": string,"created_at": string,"edited_at": string,"id": string,"locale": string,"rating": number,"reply_body": string,"reply_created_at": string,"reply_edited_at": string,"reply_hidden_reason": string,"reply_status": string,"reviewer_name": string,"total_count": number,"trip_month": string,"trip_title": string,"trip_title_ar": string
            }[]
                           },
"my_agency_unreplied_review_count":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"my_booking_access":
{ Args: { "p_reference": string }; Returns: boolean
                           },
"my_bookings":
{ Args: Record<PropertyKey, never>; Returns: {
              "adults": number,"agency_name": string,"agency_name_ar": string,"children": number,"departs_at": string,"latest_refund_status": string,"reference": string,"status": string,"total_piasters": number,"trip_title": string
            }[]
                           },
"my_custom_request":
{ Args: Record<PropertyKey, never>; Returns: {
              "activities": Json,"adults": number,"agency_count": number,"budget_amount": number,"budget_currency": string,"can_extend": boolean,"child_ages": (number)[],"city": string,"closes_at": string,"flexible": boolean,"group_type": string,"nights": number,"offers": Json,"own_activities": (string)[],"places": Json,"request_id": string,"stay": string,"trip_date": string
            }[]
                           },
"my_details":
{ Args: Record<PropertyKey, never>; Returns: {
              "full_name": string,"nationality": string,"phone": string
            }[]
                           },
"my_reviewable_bookings":
{ Args: Record<PropertyKey, never>; Returns: {
              "reference": string
            }[]
                           },
"my_saved_cards":
{ Args: Record<PropertyKey, never>; Returns: {
              "brand": string,"exp_month": number,"exp_year": number,"id": string,"last4": string
            }[]
                           },
"my_tourist_email":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"note_staff_device":
{ Args: { "p_device": string }; Returns: boolean
                           },
"order_custom_offer_photos":
{ Args: { "p_offer_id": string,"p_photo_ids": (string)[] }; Returns: Json
                           },
"payment_saves_card":
{ Args: { "p_payment_id": string,"p_user_id": string }; Returns: undefined
                           },
"payout_details":
{ Args: { "p_agency_id"?: string,"p_history"?: boolean }; Returns: {
              "account": string,"account_name": string,"agency_id": string,"is_current": boolean,"is_first": boolean,"method": string,"provider": string,"saved_at": string
            }[]
                           },
"rate_limit_retry_after":
{ Args: { "p_key": string,"p_max": number,"p_window_seconds": number }; Returns: number
                           },
"ratings_of_agencies":
{ Args: { "p_agency_ids": (string)[] }; Returns: {
              "agency_id": string,"average": number,"review_count": number
            }[]
                           },
"record_password_reset":
{ Args: { "p_user_id": string }; Returns: number
                           },
"record_tourist_password":
{ Args: { "p_change": string,"p_user_id": string }; Returns: undefined
                           },
"record_two_step_enrolled":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"record_two_step_reset":
{ Args: { "p_factors_removed": number,"p_sessions_ended": number,"p_user_id": string }; Returns: undefined
                           },
"recovery_codes_left":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"refund_request_failed":
{ Args: { "p_refund_id": string }; Returns: string
                           },
"refund_requested":
{ Args: { "p_provider_refund_id": string,"p_refund_id": string }; Returns: undefined
                           },
"release_custom_media":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"release_media_files":
{ Args: { "p_names": (string)[] }; Returns: string[]
                           },
"release_media_folder":
{ Args: { "p_trip_id": string }; Returns: string[]
                           },
"release_stale_media_uploads":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"remove_custom_offer_photo":
{ Args: { "p_offer_id": string,"p_photo_id": string }; Returns: Json
                           },
"request_cancellation_by_account":
{ Args: { "p_reason": string,"p_reference": string,"p_user_id": string }; Returns: {
              "booking_id": string,"created_at": string,"request_id": string
            }[]
                           },
"request_cancellation_by_token":
{ Args: { "p_booking_id": string,"p_reason": string,"p_via": string }; Returns: {
              "booking_id": string,"created_at": string,"request_id": string
            }[]
                           },
"reserve_media_upload":
{ Args: { "p_byte_size": number,"p_content_type": string,"p_name": string }; Returns: undefined
                           },
"review_booking_reference":
{ Args: { "p_review_id": string }; Returns: string
                           },
"review_for_booking":
{ Args: { "p_booking_id": string }; Returns: {
              "can_edit": boolean,"can_write": boolean,"comment": string,"created_at": string,"editable_until": string,"edited_at": string,"hidden_reason": string,"rating": number,"review_id": string,"reviewer_name": string,"status": string,"writable_until": string
            }[]
                           },
"reviews_of_agency":
{ Args: { "p_agency_id": string,"p_limit": number,"p_offset": number }; Returns: {
              "comment": string,"created_at": string,"edited_at": string,"id": string,"locale": string,"rating": number,"reply_body": string,"reply_created_at": string,"reply_edited_at": string,"reviewer_name": string,"trip_month": string,"trip_public": boolean,"trip_slug": string,"trip_title": string,"trip_title_ar": string
            }[]
                           },
"save_agency_payout_details":
{ Args: { "p_account": string,"p_account_name": string,"p_method": string,"p_provider": string,"p_user_id": string }; Returns: string
                           },
"save_custom_offer_draft":
{ Args: { "p_answers": Json,"p_draft_version"?: number,"p_request_id": string }; Returns: {
              "draft_version": number,"offer_id": string
            }[]
                           },
"save_my_agency_places":
{ Args: { "p_destination_ids": (string)[] }; Returns: number
                           },
"save_my_details":
{ Args: { "p_full_name": string,"p_nationality": string,"p_phone": string }; Returns: undefined
                           },
"save_review_by_account":
{ Args: { "p_comment": string,"p_rating": number,"p_reference": string,"p_user_id": string }; Returns: {
              "booking_id": string,"created": boolean,"review_id": string
            }[]
                           },
"save_review_by_token":
{ Args: { "p_booking_id": string,"p_comment": string,"p_rating": number,"p_via": string }; Returns: {
              "booking_id": string,"created": boolean,"review_id": string
            }[]
                           },
"save_review_reply":
{ Args: { "p_body": string,"p_review_id": string }; Returns: undefined
                           },
"saved_card_reference":
{ Args: { "p_card_id": string,"p_user_id": string }; Returns: {
              "provider": string,"provider_method_id": string
            }[]
                           },
"trip_departures":
{ Args: { "p_cutoff_hours": number,"p_trip_id": string }; Returns: {
              "adult_price_piasters": number,"available_seats": number,"child_price_piasters": number,"departs_at": string,"id": string
            }[]
                           },
"trip_last_changes":
{ Args: Record<PropertyKey, never>; Returns: {
              "changed_at": string,"trip_id": string
            }[]
                           },
"trip_price_ranges":
{ Args: { "p_cutoff_hours": number }; Returns: {
              "max_adult_piasters": number,"min_adult_piasters": number,"trip_id": string
            }[]
                           },
"trip_ratings":
{ Args: { "p_trip_ids": (string)[] }; Returns: {
              "average": number,"review_count": number,"trip_id": string
            }[]
                           },
"trip_reviews":
{ Args: { "p_limit": number,"p_offset": number,"p_trip_id": string }; Returns: {
              "comment": string,"created_at": string,"edited_at": string,"id": string,"locale": string,"rating": number,"reply_body": string,"reply_created_at": string,"reply_edited_at": string,"reviewer_name": string,"trip_month": string
            }[]
                           },
"trips_next_departures":
{ Args: { "p_cutoff_hours": number,"p_trip_ids": (string)[] }; Returns: {
              "available_seats": number,"departs_at": string,"departure_id": string,"has_open_dates": boolean,"trip_id": string
            }[]
                           },
"turn_off_two_step":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"use_booking_sign_in_link":
{ Args: { "p_booking_id": string,"p_expires_at": string }; Returns: boolean
                           },
"use_recovery_code":
{ Args: { "p_code": string }; Returns: string
                           },
"withdraw_custom_offer":
{ Args: { "p_offer_id": string }; Returns: undefined
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "agencies": {
                  Row: {
                    "about": string | null,"created_at": string,"created_by": string | null,"disabled_at": string | null,"disabled_reason": string | null,"founded_year": number | null,"id": string,"logo_path": string | null,"name": string,"name_ar": string | null,"office_area": string | null,"slug": string,"tagline": string | null,"updated_at": string,"verified_at": string | null
                  }
                  Insert: {
                    "about"?: string | null,"created_at"?: string,"created_by"?: string | null,"disabled_at"?: string | null,"disabled_reason"?: string | null,"founded_year"?: number | null,"id"?: string,"logo_path"?: string | null,"name": string,"name_ar"?: string | null,"office_area"?: string | null,"slug": string,"tagline"?: string | null,"updated_at"?: string,"verified_at"?: string | null
                  }
                  Update: {
                    "about"?: string | null,"created_at"?: string,"created_by"?: string | null,"disabled_at"?: string | null,"disabled_reason"?: string | null,"founded_year"?: number | null,"id"?: string,"logo_path"?: string | null,"name"?: string,"name_ar"?: string | null,"office_area"?: string | null,"slug"?: string,"tagline"?: string | null,"updated_at"?: string,"verified_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"agency_contacts": {
                  Row: {
                    "agency_id": string,"contact_person": string | null,"created_at": string,"created_by": string | null,"email": string | null,"notes": string | null,"phone": string | null,"updated_at": string,"whatsapp": string | null
                  }
                  Insert: {
                    "agency_id": string,"contact_person"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"notes"?: string | null,"phone"?: string | null,"updated_at"?: string,"whatsapp"?: string | null
                  }
                  Update: {
                    "agency_id"?: string,"contact_person"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"notes"?: string | null,"phone"?: string | null,"updated_at"?: string,"whatsapp"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "agency_contacts_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: true
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    }
                  ]
                },"agency_destinations": {
                  Row: {
                    "agency_id": string,"destination_id": string
                  }
                  Insert: {
                    "agency_id": string,"destination_id": string
                  }
                  Update: {
                    "agency_id"?: string,"destination_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agency_destinations_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "agency_destinations_destination_id_fkey"
      columns: ["destination_id"]
isOneToOne: false
      referencedRelation: "destinations"
      referencedColumns: ["id"]
    }
                  ]
                },"agency_media": {
                  Row: {
                    "agency_id": string,"byte_size": number,"caption": string | null,"created_at": string,"created_by": string | null,"height": number,"id": string,"kind": string,"position": number,"poster_path": string | null,"storage_path": string,"width": number
                  }
                  Insert: {
                    "agency_id": string,"byte_size"?: number,"caption"?: string | null,"created_at"?: string,"created_by"?: string | null,"height": number,"id"?: string,"kind": string,"position"?: number,"poster_path"?: string | null,"storage_path": string,"width": number
                  }
                  Update: {
                    "agency_id"?: string,"byte_size"?: number,"caption"?: string | null,"created_at"?: string,"created_by"?: string | null,"height"?: number,"id"?: string,"kind"?: string,"position"?: number,"poster_path"?: string | null,"storage_path"?: string,"width"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "agency_media_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    }
                  ]
                },"agency_payout_details": {
                  Row: {
                    "account": string,"account_name": string,"agency_id": string,"created_at": string,"created_by": string,"id": number,"method": string,"provider": string | null
                  }
                  Insert: {
                    "account": string,"account_name": string,"agency_id": string,"created_at"?: string,"created_by": string,"id"?: never,"method": string,"provider"?: string | null
                  }
                  Update: {
                    "account"?: string,"account_name"?: string,"agency_id"?: string,"created_at"?: string,"created_by"?: string,"id"?: never,"method"?: string,"provider"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "agency_payout_details_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    }
                  ]
                },"agency_verification_items": {
                  Row: {
                    "agency_id": string,"checked_at": string | null,"checked_by": string | null,"created_at": string,"document_path": string | null,"id": string,"requirement": string,"updated_at": string,"value": string | null
                  }
                  Insert: {
                    "agency_id": string,"checked_at"?: string | null,"checked_by"?: string | null,"created_at"?: string,"document_path"?: string | null,"id"?: string,"requirement": string,"updated_at"?: string,"value"?: string | null
                  }
                  Update: {
                    "agency_id"?: string,"checked_at"?: string | null,"checked_by"?: string | null,"created_at"?: string,"document_path"?: string | null,"id"?: string,"requirement"?: string,"updated_at"?: string,"value"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "agency_verification_items_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    }
                  ]
                },"agency_verifications": {
                  Row: {
                    "agency_id": string,"approved_without_checks": boolean,"created_at": string,"created_by": string | null,"notes": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  Insert: {
                    "agency_id": string,"approved_without_checks"?: boolean,"created_at"?: string,"created_by"?: string | null,"notes"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "agency_id"?: string,"approved_without_checks"?: boolean,"created_at"?: string,"created_by"?: string | null,"notes"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "agency_verifications_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: true
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor_role": string,"actor_user_id": string | null,"entity_id": string,"entity_type": string,"id": number,"new_value": Json | null,"occurred_at": string,"old_value": Json | null
                  }
                  Insert: {
                    "action": string,"actor_role": string,"actor_user_id"?: string | null,"entity_id": string,"entity_type": string,"id"?: never,"new_value"?: Json | null,"occurred_at"?: string,"old_value"?: Json | null
                  }
                  Update: {
                    "action"?: string,"actor_role"?: string,"actor_user_id"?: string | null,"entity_id"?: string,"entity_type"?: string,"id"?: never,"new_value"?: Json | null,"occurred_at"?: string,"old_value"?: Json | null
                  }
                  Relationships: [
                    
                  ]
                },"booking_link_uses": {
                  Row: {
                    "booking_id": string,"expires_at": string,"used_at": string
                  }
                  Insert: {
                    "booking_id": string,"expires_at": string,"used_at"?: string
                  }
                  Update: {
                    "booking_id"?: string,"expires_at"?: string,"used_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "booking_link_uses_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    }
                  ]
                },"booking_notes": {
                  Row: {
                    "body": string,"booking_id": string,"created_at": string,"created_by": string,"id": string
                  }
                  Insert: {
                    "body": string,"booking_id": string,"created_at"?: string,"created_by"?: string,"id"?: string
                  }
                  Update: {
                    "body"?: string,"booking_id"?: string,"created_at"?: string,"created_by"?: string,"id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "booking_notes_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    }
                  ]
                },"booking_travelers": {
                  Row: {
                    "booking_id": string,"created_at": string,"full_name": string,"id": string,"nationality": string | null,"position": number,"type": string
                  }
                  Insert: {
                    "booking_id": string,"created_at"?: string,"full_name": string,"id"?: string,"nationality"?: string | null,"position": number,"type": string
                  }
                  Update: {
                    "booking_id"?: string,"created_at"?: string,"full_name"?: string,"id"?: string,"nationality"?: string | null,"position"?: number,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "booking_travelers_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    }
                  ]
                },"bookings": {
                  Row: {
                    "add_ons": NonNullable<Json>,"add_ons_egyptians": number | null,"add_ons_others": number | null,"add_ons_piasters": number,"adult_price_piasters": number | null,"adults": number,"agency_email_sent_at": string | null,"agency_id": string,"analytics_id": string | null,"cancellation_email_sent_at": string | null,"cancellation_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"child_price_piasters": number | null,"children": number,"client_hash": string | null,"commission_bps": number,"confirmation_email_sent_at": string | null,"confirmed_at": string | null,"created_at": string,"currency": string,"departs_at": string,"departure_id": string,"details_erased_at": string | null,"discount_piasters": number,"free_cancellation_hours": number,"group_price_piasters": number | null,"hold_expires_at": string,"hold_extended": boolean,"hotel_name": string | null,"id": string,"joins_by": string | null,"lead_email": string | null,"lead_nationality": string | null,"lead_phone": string | null,"locale": string,"mandatory_fees": NonNullable<Json>,"ops_email_sent_at": string | null,"promo_code": string | null,"promo_code_id": string | null,"promo_customer_key": string | null,"promo_percent": number | null,"reference": string,"refund_email_sent_at": string | null,"seats": number | null,"status": string,"token_version": number,"total_piasters": number,"trip_id": string,"updated_at": string
                  }
                  Insert: {
                    "add_ons"?: NonNullable<Json>,"add_ons_egyptians"?: number | null,"add_ons_others"?: number | null,"add_ons_piasters"?: number,"adult_price_piasters"?: number | null,"adults": number,"agency_email_sent_at"?: string | null,"agency_id": string,"analytics_id"?: string | null,"cancellation_email_sent_at"?: string | null,"cancellation_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"child_price_piasters"?: number | null,"children": number,"client_hash"?: string | null,"commission_bps": number,"confirmation_email_sent_at"?: string | null,"confirmed_at"?: string | null,"created_at"?: string,"currency"?: string,"departs_at": string,"departure_id": string,"details_erased_at"?: string | null,"discount_piasters"?: number,"free_cancellation_hours": number,"group_price_piasters"?: number | null,"hold_expires_at": string,"hold_extended"?: boolean,"hotel_name"?: string | null,"id"?: string,"joins_by"?: string | null,"lead_email"?: string | null,"lead_nationality"?: string | null,"lead_phone"?: string | null,"locale": string,"mandatory_fees"?: NonNullable<Json>,"ops_email_sent_at"?: string | null,"promo_code"?: string | null,"promo_code_id"?: string | null,"promo_customer_key"?: string | null,"promo_percent"?: number | null,"reference": string,"refund_email_sent_at"?: string | null,"seats"?: never,"status": string,"token_version"?: number,"total_piasters": number,"trip_id": string,"updated_at"?: string
                  }
                  Update: {
                    "add_ons"?: NonNullable<Json>,"add_ons_egyptians"?: number | null,"add_ons_others"?: number | null,"add_ons_piasters"?: number,"adult_price_piasters"?: number | null,"adults"?: number,"agency_email_sent_at"?: string | null,"agency_id"?: string,"analytics_id"?: string | null,"cancellation_email_sent_at"?: string | null,"cancellation_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"child_price_piasters"?: number | null,"children"?: number,"client_hash"?: string | null,"commission_bps"?: number,"confirmation_email_sent_at"?: string | null,"confirmed_at"?: string | null,"created_at"?: string,"currency"?: string,"departs_at"?: string,"departure_id"?: string,"details_erased_at"?: string | null,"discount_piasters"?: number,"free_cancellation_hours"?: number,"group_price_piasters"?: number | null,"hold_expires_at"?: string,"hold_extended"?: boolean,"hotel_name"?: string | null,"id"?: string,"joins_by"?: string | null,"lead_email"?: string | null,"lead_nationality"?: string | null,"lead_phone"?: string | null,"locale"?: string,"mandatory_fees"?: NonNullable<Json>,"ops_email_sent_at"?: string | null,"promo_code"?: string | null,"promo_code_id"?: string | null,"promo_customer_key"?: string | null,"promo_percent"?: number | null,"reference"?: string,"refund_email_sent_at"?: string | null,"seats"?: never,"status"?: string,"token_version"?: number,"total_piasters"?: number,"trip_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bookings_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_departure_id_fkey"
      columns: ["departure_id"]
isOneToOne: false
      referencedRelation: "departures"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_promo_code_id_fkey"
      columns: ["promo_code_id"]
isOneToOne: false
      referencedRelation: "promo_codes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"cancellation_requests": {
                  Row: {
                    "booking_id": string,"created_at": string,"decided_at": string | null,"decided_by": string | null,"decline_note": string | null,"id": string,"reason": string,"requester_user_id": string | null,"status": string,"via": string
                  }
                  Insert: {
                    "booking_id": string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decline_note"?: string | null,"id"?: string,"reason": string,"requester_user_id"?: string | null,"status"?: string,"via": string
                  }
                  Update: {
                    "booking_id"?: string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decline_note"?: string | null,"id"?: string,"reason"?: string,"requester_user_id"?: string | null,"status"?: string,"via"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cancellation_requests_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    }
                  ]
                },"custom_offer_media": {
                  Row: {
                    "created_at": string,"height": number,"id": string,"offer_id": string,"position": number,"storage_path": string,"width": number
                  }
                  Insert: {
                    "created_at"?: string,"height": number,"id"?: string,"offer_id": string,"position": number,"storage_path": string,"width": number
                  }
                  Update: {
                    "created_at"?: string,"height"?: number,"id"?: string,"offer_id"?: string,"position"?: number,"storage_path"?: string,"width"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "custom_offer_media_offer_id_fkey"
      columns: ["offer_id"]
isOneToOne: false
      referencedRelation: "custom_offers"
      referencedColumns: ["id"]
    }
                  ]
                },"custom_offers": {
                  Row: {
                    "adult_price_piasters": number | null,"agency_id": string,"answers": Json | null,"changed_at": string | null,"child_max_age": number | null,"child_price_piasters": number | null,"created_at": string,"draft_answers": NonNullable<Json>,"draft_version": number,"emailed_version": number,"fields": Json | null,"group_price_piasters": number | null,"id": string,"offer_date": string | null,"own_answers": Json | null,"page": Json | null,"price_basis": string | null,"request_id": string,"sent_at": string | null,"status": string,"total_piasters": number | null,"version": number
                  }
                  Insert: {
                    "adult_price_piasters"?: number | null,"agency_id": string,"answers"?: Json | null,"changed_at"?: string | null,"child_max_age"?: number | null,"child_price_piasters"?: number | null,"created_at"?: string,"draft_answers"?: NonNullable<Json>,"draft_version"?: number,"emailed_version"?: number,"fields"?: Json | null,"group_price_piasters"?: number | null,"id"?: string,"offer_date"?: string | null,"own_answers"?: Json | null,"page"?: Json | null,"price_basis"?: string | null,"request_id": string,"sent_at"?: string | null,"status"?: string,"total_piasters"?: number | null,"version"?: number
                  }
                  Update: {
                    "adult_price_piasters"?: number | null,"agency_id"?: string,"answers"?: Json | null,"changed_at"?: string | null,"child_max_age"?: number | null,"child_price_piasters"?: number | null,"created_at"?: string,"draft_answers"?: NonNullable<Json>,"draft_version"?: number,"emailed_version"?: number,"fields"?: Json | null,"group_price_piasters"?: number | null,"id"?: string,"offer_date"?: string | null,"own_answers"?: Json | null,"page"?: Json | null,"price_basis"?: string | null,"request_id"?: string,"sent_at"?: string | null,"status"?: string,"total_piasters"?: number | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "custom_offers_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "custom_offers_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "custom_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"custom_request_agencies": {
                  Row: {
                    "agency_id": string,"email_refused_at": string | null,"emailed_at": string | null,"outcome": string | null,"request_id": string
                  }
                  Insert: {
                    "agency_id": string,"email_refused_at"?: string | null,"emailed_at"?: string | null,"outcome"?: string | null,"request_id": string
                  }
                  Update: {
                    "agency_id"?: string,"email_refused_at"?: string | null,"emailed_at"?: string | null,"outcome"?: string | null,"request_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "custom_request_agencies_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "custom_request_agencies_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "custom_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"custom_request_destinations": {
                  Row: {
                    "destination_id": string,"request_id": string
                  }
                  Insert: {
                    "destination_id": string,"request_id": string
                  }
                  Update: {
                    "destination_id"?: string,"request_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "custom_request_destinations_destination_id_fkey"
      columns: ["destination_id"]
isOneToOne: false
      referencedRelation: "destinations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "custom_request_destinations_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "custom_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"custom_requests": {
                  Row: {
                    "activities": (string)[],"adults": number,"booking_id": string | null,"budget_amount": number | null,"budget_currency": string | null,"child_ages": (number)[],"city": string,"closed_at": string | null,"closes_at": string,"created_at": string,"extended_at": string | null,"flexible": boolean,"group_type": string,"id": string,"locale": string,"nights": number,"offers_emailed_at": string | null,"own_activities": (string)[],"status": string,"stay": string | null,"trip_date": string,"user_id": string | null
                  }
                  Insert: {
                    "activities"?: (string)[],"adults": number,"booking_id"?: string | null,"budget_amount"?: number | null,"budget_currency"?: string | null,"child_ages"?: (number)[],"city": string,"closed_at"?: string | null,"closes_at": string,"created_at"?: string,"extended_at"?: string | null,"flexible"?: boolean,"group_type": string,"id"?: string,"locale": string,"nights": number,"offers_emailed_at"?: string | null,"own_activities"?: (string)[],"status"?: string,"stay"?: string | null,"trip_date": string,"user_id"?: string | null
                  }
                  Update: {
                    "activities"?: (string)[],"adults"?: number,"booking_id"?: string | null,"budget_amount"?: number | null,"budget_currency"?: string | null,"child_ages"?: (number)[],"city"?: string,"closed_at"?: string | null,"closes_at"?: string,"created_at"?: string,"extended_at"?: string | null,"flexible"?: boolean,"group_type"?: string,"id"?: string,"locale"?: string,"nights"?: number,"offers_emailed_at"?: string | null,"own_activities"?: (string)[],"status"?: string,"stay"?: string | null,"trip_date"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "custom_requests_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: true
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    }
                  ]
                },"departures": {
                  Row: {
                    "adult_price_piasters": number | null,"allocated_seats": number,"cancelled_at": string | null,"child_price_piasters": number | null,"created_at": string,"created_by": string | null,"departs_at": string,"id": string,"status": string,"trip_id": string,"updated_at": string
                  }
                  Insert: {
                    "adult_price_piasters"?: number | null,"allocated_seats": number,"cancelled_at"?: string | null,"child_price_piasters"?: number | null,"created_at"?: string,"created_by"?: string | null,"departs_at": string,"id"?: string,"status"?: string,"trip_id": string,"updated_at"?: string
                  }
                  Update: {
                    "adult_price_piasters"?: number | null,"allocated_seats"?: number,"cancelled_at"?: string | null,"child_price_piasters"?: number | null,"created_at"?: string,"created_by"?: string | null,"departs_at"?: string,"id"?: string,"status"?: string,"trip_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "departures_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"destinations": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"image_credit": string | null,"image_credit_url": string | null,"image_path": string | null,"name": string,"name_ar": string | null,"slug": string,"updated_at": string
                  }
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"image_credit"?: string | null,"image_credit_url"?: string | null,"image_path"?: string | null,"name": string,"name_ar"?: string | null,"slug": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"image_credit"?: string | null,"image_credit_url"?: string | null,"image_path"?: string | null,"name"?: string,"name_ar"?: string | null,"slug"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"fx_rates": {
                  Row: {
                    "currency": string,"fetched_at": string,"per_egp_e10": number,"source_next_update_at": string,"source_updated_at": string
                  }
                  Insert: {
                    "currency": string,"fetched_at"?: string,"per_egp_e10": number,"source_next_update_at": string,"source_updated_at": string
                  }
                  Update: {
                    "currency"?: string,"fetched_at"?: string,"per_egp_e10"?: number,"source_next_update_at"?: string,"source_updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"payment_events": {
                  Row: {
                    "event_id": string,"event_type": string,"id": string,"livemode": boolean,"outcome": string,"payment_id": string | null,"processed_at": string | null,"provider": string,"provider_session_id": string | null,"received_at": string
                  }
                  Insert: {
                    "event_id": string,"event_type": string,"id"?: string,"livemode": boolean,"outcome": string,"payment_id"?: string | null,"processed_at"?: string | null,"provider": string,"provider_session_id"?: string | null,"received_at"?: string
                  }
                  Update: {
                    "event_id"?: string,"event_type"?: string,"id"?: string,"livemode"?: boolean,"outcome"?: string,"payment_id"?: string | null,"processed_at"?: string | null,"provider"?: string,"provider_session_id"?: string | null,"received_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_events_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount_piasters": number,"booking_id": string,"checkout_url": string | null,"created_at": string,"currency": string,"failed_at": string | null,"failure_reason": string | null,"id": string,"last_checked_at": string | null,"paid_amount_piasters": number | null,"paid_at": string | null,"paid_currency": string | null,"provider": string,"provider_payment_id": string | null,"provider_session_id": string | null,"save_card_for": string | null,"status": string,"updated_at": string
                  }
                  Insert: {
                    "amount_piasters": number,"booking_id": string,"checkout_url"?: string | null,"created_at"?: string,"currency"?: string,"failed_at"?: string | null,"failure_reason"?: string | null,"id"?: string,"last_checked_at"?: string | null,"paid_amount_piasters"?: number | null,"paid_at"?: string | null,"paid_currency"?: string | null,"provider": string,"provider_payment_id"?: string | null,"provider_session_id"?: string | null,"save_card_for"?: string | null,"status": string,"updated_at"?: string
                  }
                  Update: {
                    "amount_piasters"?: number,"booking_id"?: string,"checkout_url"?: string | null,"created_at"?: string,"currency"?: string,"failed_at"?: string | null,"failure_reason"?: string | null,"id"?: string,"last_checked_at"?: string | null,"paid_amount_piasters"?: number | null,"paid_at"?: string | null,"paid_currency"?: string | null,"provider"?: string,"provider_payment_id"?: string | null,"provider_session_id"?: string | null,"save_card_for"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    }
                  ]
                },"promo_code_targets": {
                  Row: {
                    "agency_id": string | null,"created_at": string,"id": string,"promo_code_id": string,"trip_id": string | null
                  }
                  Insert: {
                    "agency_id"?: string | null,"created_at"?: string,"id"?: string,"promo_code_id": string,"trip_id"?: string | null
                  }
                  Update: {
                    "agency_id"?: string | null,"created_at"?: string,"id"?: string,"promo_code_id"?: string,"trip_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "promo_code_targets_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "promo_code_targets_promo_code_id_fkey"
      columns: ["promo_code_id"]
isOneToOne: false
      referencedRelation: "promo_codes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "promo_code_targets_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"promo_codes": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"ends_at": string | null,"first_booking_only": boolean,"id": string,"label": string,"max_discount_piasters": number | null,"percent": number,"scope": string,"starts_at": string,"status": string,"updated_at": string
                  }
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string | null,"first_booking_only"?: boolean,"id"?: string,"label": string,"max_discount_piasters"?: number | null,"percent": number,"scope"?: string,"starts_at"?: string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string | null,"first_booking_only"?: boolean,"id"?: string,"label"?: string,"max_discount_piasters"?: number | null,"percent"?: number,"scope"?: string,"starts_at"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"rate_limits": {
                  Row: {
                    "count": number,"key": string,"window_start": string
                  }
                  Insert: {
                    "count"?: number,"key": string,"window_start": string
                  }
                  Update: {
                    "count"?: number,"key"?: string,"window_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"refunds": {
                  Row: {
                    "amount_piasters": number,"booking_id": string,"created_at": string,"created_by": string | null,"currency": string,"id": string,"last_error_at": string | null,"payment_id": string,"provider_refund_id": string | null,"reason": string | null,"refunded_at": string | null,"requested_at": string | null,"status": string,"updated_at": string
                  }
                  Insert: {
                    "amount_piasters": number,"booking_id": string,"created_at"?: string,"created_by"?: string | null,"currency": string,"id"?: string,"last_error_at"?: string | null,"payment_id": string,"provider_refund_id"?: string | null,"reason"?: string | null,"refunded_at"?: string | null,"requested_at"?: string | null,"status": string,"updated_at"?: string
                  }
                  Update: {
                    "amount_piasters"?: number,"booking_id"?: string,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"id"?: string,"last_error_at"?: string | null,"payment_id"?: string,"provider_refund_id"?: string | null,"reason"?: string | null,"refunded_at"?: string | null,"requested_at"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "refunds_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "refunds_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    }
                  ]
                },"review_replies": {
                  Row: {
                    "agency_id": string,"author_user_id": string | null,"body": string,"created_at": string,"edited_at": string | null,"hidden_at": string | null,"hidden_by": string | null,"hidden_reason": string | null,"review_id": string,"status": string
                  }
                  Insert: {
                    "agency_id": string,"author_user_id"?: string | null,"body": string,"created_at"?: string,"edited_at"?: string | null,"hidden_at"?: string | null,"hidden_by"?: string | null,"hidden_reason"?: string | null,"review_id": string,"status"?: string
                  }
                  Update: {
                    "agency_id"?: string,"author_user_id"?: string | null,"body"?: string,"created_at"?: string,"edited_at"?: string | null,"hidden_at"?: string | null,"hidden_by"?: string | null,"hidden_reason"?: string | null,"review_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "review_replies_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "review_replies_review_id_fkey"
      columns: ["review_id"]
isOneToOne: true
      referencedRelation: "reviews"
      referencedColumns: ["id"]
    }
                  ]
                },"review_requests": {
                  Row: {
                    "booking_id": string,"sent_at": string
                  }
                  Insert: {
                    "booking_id": string,"sent_at"?: string
                  }
                  Update: {
                    "booking_id"?: string,"sent_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "review_requests_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: true
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    }
                  ]
                },"reviews": {
                  Row: {
                    "agency_id": string,"author_user_id": string | null,"booking_id": string,"comment": string,"created_at": string,"edited_at": string | null,"hidden_at": string | null,"hidden_by": string | null,"hidden_reason": string | null,"id": string,"locale": string,"rating": number,"reviewer_name": string | null,"status": string,"trip_id": string,"trip_month": string,"via": string
                  }
                  Insert: {
                    "agency_id": string,"author_user_id"?: string | null,"booking_id": string,"comment": string,"created_at"?: string,"edited_at"?: string | null,"hidden_at"?: string | null,"hidden_by"?: string | null,"hidden_reason"?: string | null,"id"?: string,"locale": string,"rating": number,"reviewer_name"?: string | null,"status"?: string,"trip_id": string,"trip_month": string,"via": string
                  }
                  Update: {
                    "agency_id"?: string,"author_user_id"?: string | null,"booking_id"?: string,"comment"?: string,"created_at"?: string,"edited_at"?: string | null,"hidden_at"?: string | null,"hidden_by"?: string | null,"hidden_reason"?: string | null,"id"?: string,"locale"?: string,"rating"?: number,"reviewer_name"?: string | null,"status"?: string,"trip_id"?: string,"trip_month"?: string,"via"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reviews_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reviews_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: true
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reviews_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"saved_cards": {
                  Row: {
                    "brand": string,"created_at": string,"exp_month": number,"exp_year": number,"id": string,"last4": string,"provider": string,"provider_method_id": string,"user_id": string
                  }
                  Insert: {
                    "brand": string,"created_at"?: string,"exp_month": number,"exp_year": number,"id"?: string,"last4": string,"provider": string,"provider_method_id": string,"user_id": string
                  }
                  Update: {
                    "brand"?: string,"created_at"?: string,"exp_month"?: number,"exp_year"?: number,"id"?: string,"last4"?: string,"provider"?: string,"provider_method_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"settlements": {
                  Row: {
                    "agency_id": string,"amount_piasters": number,"booking_id": string,"booking_refunded_at": string | null,"commission_piasters": number,"created_at": string,"currency": string,"eligible_at": string,"gross_piasters": number,"hold_reason": string | null,"id": string,"paid_on": string | null,"payout_reference": string | null,"processing_at": string | null,"settled_at": string | null,"status": string,"updated_at": string
                  }
                  Insert: {
                    "agency_id": string,"amount_piasters": number,"booking_id": string,"booking_refunded_at"?: string | null,"commission_piasters": number,"created_at"?: string,"currency"?: string,"eligible_at": string,"gross_piasters": number,"hold_reason"?: string | null,"id"?: string,"paid_on"?: string | null,"payout_reference"?: string | null,"processing_at"?: string | null,"settled_at"?: string | null,"status": string,"updated_at"?: string
                  }
                  Update: {
                    "agency_id"?: string,"amount_piasters"?: number,"booking_id"?: string,"booking_refunded_at"?: string | null,"commission_piasters"?: number,"created_at"?: string,"currency"?: string,"eligible_at"?: string,"gross_piasters"?: number,"hold_reason"?: string | null,"id"?: string,"paid_on"?: string | null,"payout_reference"?: string | null,"processing_at"?: string | null,"settled_at"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "settlements_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "settlements_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: true
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    }
                  ]
                },"site_settings": {
                  Row: {
                    "custom_trips": string,"custom_trips_test_agency_id": string | null,"hero_image_path": string | null,"id": boolean,"reviews_enabled": boolean,"updated_at": string,"updated_by": string | null
                  }
                  Insert: {
                    "custom_trips"?: string,"custom_trips_test_agency_id"?: string | null,"hero_image_path"?: string | null,"id"?: boolean,"reviews_enabled"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "custom_trips"?: string,"custom_trips_test_agency_id"?: string | null,"hero_image_path"?: string | null,"id"?: boolean,"reviews_enabled"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "site_settings_custom_trips_test_agency_id_fkey"
      columns: ["custom_trips_test_agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    }
                  ]
                },"staff_members": {
                  Row: {
                    "agency_id": string | null,"created_at": string,"created_by": string | null,"disabled_at": string | null,"disabled_reason": string | null,"display_name": string,"email": string,"must_change_password": boolean,"password_issued_at": string | null,"phone": string | null,"role": string,"updated_at": string,"user_id": string
                  }
                  Insert: {
                    "agency_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"disabled_at"?: string | null,"disabled_reason"?: string | null,"display_name": string,"email": string,"must_change_password"?: boolean,"password_issued_at"?: string | null,"phone"?: string | null,"role": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "agency_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"disabled_at"?: string | null,"disabled_reason"?: string | null,"display_name"?: string,"email"?: string,"must_change_password"?: boolean,"password_issued_at"?: string | null,"phone"?: string | null,"role"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_members_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: true
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    }
                  ]
                },"tourist_details": {
                  Row: {
                    "full_name": string,"nationality": string,"phone": string,"updated_at": string,"user_id": string
                  }
                  Insert: {
                    "full_name": string,"nationality": string,"phone": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "full_name"?: string,"nationality"?: string,"phone"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"trip_drafts": {
                  Row: {
                    "answers": NonNullable<Json>,"created_at": string,"held_back": Json | null,"submitted_at": string | null,"submitted_by": string | null,"trip_id": string,"updated_at": string,"updated_by": string | null
                  }
                  Insert: {
                    "answers"?: NonNullable<Json>,"created_at"?: string,"held_back"?: Json | null,"submitted_at"?: string | null,"submitted_by"?: string | null,"trip_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "answers"?: NonNullable<Json>,"created_at"?: string,"held_back"?: Json | null,"submitted_at"?: string | null,"submitted_by"?: string | null,"trip_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_drafts_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: true
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trip_media": {
                  Row: {
                    "approved_for": (string)[],"byte_size": number,"caption": string | null,"created_at": string,"created_by": string | null,"custom_offer_id": string | null,"height": number,"id": string,"kind": string,"on_page": boolean,"position": number,"poster_path": string | null,"reject_reason": string | null,"review": string,"reviewed_at": string | null,"reviewed_by": string | null,"slot": string | null,"storage_path": string,"trip_id": string,"width": number
                  }
                  Insert: {
                    "approved_for"?: (string)[],"byte_size"?: number,"caption"?: string | null,"created_at"?: string,"created_by"?: string | null,"custom_offer_id"?: string | null,"height": number,"id"?: string,"kind": string,"on_page"?: boolean,"position"?: number,"poster_path"?: string | null,"reject_reason"?: string | null,"review"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"slot"?: string | null,"storage_path": string,"trip_id": string,"width": number
                  }
                  Update: {
                    "approved_for"?: (string)[],"byte_size"?: number,"caption"?: string | null,"created_at"?: string,"created_by"?: string | null,"custom_offer_id"?: string | null,"height"?: number,"id"?: string,"kind"?: string,"on_page"?: boolean,"position"?: number,"poster_path"?: string | null,"reject_reason"?: string | null,"review"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"slot"?: string | null,"storage_path"?: string,"trip_id"?: string,"width"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_media_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trip_option_requests": {
                  Row: {
                    "agency_id": string,"created_at": string,"created_by": string | null,"handled_at": string | null,"handled_by": string | null,"id": string,"kind": string,"name": string,"status": string,"trip_id": string | null
                  }
                  Insert: {
                    "agency_id": string,"created_at"?: string,"created_by"?: string | null,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: string,"kind": string,"name": string,"status"?: string,"trip_id"?: string | null
                  }
                  Update: {
                    "agency_id"?: string,"created_at"?: string,"created_by"?: string | null,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: string,"kind"?: string,"name"?: string,"status"?: string,"trip_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_option_requests_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "trip_option_requests_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trip_options": {
                  Row: {
                    "city": string | null,"code": string,"created_at": string,"created_by": string | null,"destination_id": string | null,"details": NonNullable<Json>,"id": string,"is_active": boolean,"kind": string,"label": string,"label_ar": string,"updated_at": string
                  }
                  Insert: {
                    "city"?: string | null,"code": string,"created_at"?: string,"created_by"?: string | null,"destination_id"?: string | null,"details"?: NonNullable<Json>,"id"?: string,"is_active"?: boolean,"kind": string,"label": string,"label_ar": string,"updated_at"?: string
                  }
                  Update: {
                    "city"?: string | null,"code"?: string,"created_at"?: string,"created_by"?: string | null,"destination_id"?: string | null,"details"?: NonNullable<Json>,"id"?: string,"is_active"?: boolean,"kind"?: string,"label"?: string,"label_ar"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_options_destination_id_fkey"
      columns: ["destination_id"]
isOneToOne: false
      referencedRelation: "destinations"
      referencedColumns: ["id"]
    }
                  ]
                },"trip_typed_activities": {
                  Row: {
                    "agency_id": string,"created_at": string,"created_by": string | null,"decided_at": string | null,"decided_by": string | null,"id": string,"status": string,"text": string,"text_key": string | null,"trip_id": string
                  }
                  Insert: {
                    "agency_id": string,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"status"?: string,"text": string,"text_key"?: never,"trip_id": string
                  }
                  Update: {
                    "agency_id"?: string,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"status"?: string,"text"?: string,"text_key"?: never,"trip_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_typed_activities_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "trip_typed_activities_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trips": {
                  Row: {
                    "agency_id": string,"answers": Json | null,"audience": (string)[],"child_max_age": number | null,"child_price_per_person_piasters": number | null,"created_at": string,"created_by": string | null,"custom_offer_id": string | null,"custom_offer_version": number | null,"custom_request_id": string | null,"departure_location": string | null,"description": string | null,"description_ar": string | null,"destination_id": string,"duration_days": number | null,"duration_hours": number | null,"duration_nights": number | null,"extra_costs": NonNullable<Json>,"first_published_at": string | null,"group_max": number | null,"group_min": number | null,"group_price_piasters": number | null,"hidden_by_admin": boolean,"id": string,"incl_accommodation": string | null,"incl_entry_tickets": string | null,"incl_equipment": string | null,"incl_guide": string | null,"incl_meals": string | null,"incl_transport": string | null,"included_other": (string)[],"is_featured": boolean,"itinerary": NonNullable<Json>,"meeting_point_map_url": string | null,"min_age": number | null,"not_included_other": (string)[],"notes": (string)[],"page": Json | null,"pickup_area": string | null,"pickup_instructions": string | null,"price_per_person_piasters": number | null,"published_at": string | null,"slug": string,"standard": boolean,"status": string,"summary": string | null,"summary_ar": string | null,"title": string,"title_ar": string | null,"transport_at_destination": string | null,"transport_to_destination": string | null,"unlimited_seats": boolean,"updated_at": string
                  }
                  Insert: {
                    "agency_id": string,"answers"?: Json | null,"audience"?: (string)[],"child_max_age"?: number | null,"child_price_per_person_piasters"?: number | null,"created_at"?: string,"created_by"?: string | null,"custom_offer_id"?: string | null,"custom_offer_version"?: number | null,"custom_request_id"?: string | null,"departure_location"?: string | null,"description"?: string | null,"description_ar"?: string | null,"destination_id": string,"duration_days"?: number | null,"duration_hours"?: number | null,"duration_nights"?: number | null,"extra_costs"?: NonNullable<Json>,"first_published_at"?: string | null,"group_max"?: number | null,"group_min"?: number | null,"group_price_piasters"?: number | null,"hidden_by_admin"?: boolean,"id"?: string,"incl_accommodation"?: string | null,"incl_entry_tickets"?: string | null,"incl_equipment"?: string | null,"incl_guide"?: string | null,"incl_meals"?: string | null,"incl_transport"?: string | null,"included_other"?: (string)[],"is_featured"?: boolean,"itinerary"?: NonNullable<Json>,"meeting_point_map_url"?: string | null,"min_age"?: number | null,"not_included_other"?: (string)[],"notes"?: (string)[],"page"?: Json | null,"pickup_area"?: string | null,"pickup_instructions"?: string | null,"price_per_person_piasters"?: number | null,"published_at"?: string | null,"slug": string,"standard"?: boolean,"status"?: string,"summary"?: string | null,"summary_ar"?: string | null,"title": string,"title_ar"?: string | null,"transport_at_destination"?: string | null,"transport_to_destination"?: string | null,"unlimited_seats"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "agency_id"?: string,"answers"?: Json | null,"audience"?: (string)[],"child_max_age"?: number | null,"child_price_per_person_piasters"?: number | null,"created_at"?: string,"created_by"?: string | null,"custom_offer_id"?: string | null,"custom_offer_version"?: number | null,"custom_request_id"?: string | null,"departure_location"?: string | null,"description"?: string | null,"description_ar"?: string | null,"destination_id"?: string,"duration_days"?: number | null,"duration_hours"?: number | null,"duration_nights"?: number | null,"extra_costs"?: NonNullable<Json>,"first_published_at"?: string | null,"group_max"?: number | null,"group_min"?: number | null,"group_price_piasters"?: number | null,"hidden_by_admin"?: boolean,"id"?: string,"incl_accommodation"?: string | null,"incl_entry_tickets"?: string | null,"incl_equipment"?: string | null,"incl_guide"?: string | null,"incl_meals"?: string | null,"incl_transport"?: string | null,"included_other"?: (string)[],"is_featured"?: boolean,"itinerary"?: NonNullable<Json>,"meeting_point_map_url"?: string | null,"min_age"?: number | null,"not_included_other"?: (string)[],"notes"?: (string)[],"page"?: Json | null,"pickup_area"?: string | null,"pickup_instructions"?: string | null,"price_per_person_piasters"?: number | null,"published_at"?: string | null,"slug"?: string,"standard"?: boolean,"status"?: string,"summary"?: string | null,"summary_ar"?: string | null,"title"?: string,"title_ar"?: string | null,"transport_at_destination"?: string | null,"transport_to_destination"?: string | null,"unlimited_seats"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trips_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "trips_custom_request_id_fkey"
      columns: ["custom_request_id"]
isOneToOne: false
      referencedRelation: "custom_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "trips_destination_id_fkey"
      columns: ["destination_id"]
isOneToOne: false
      referencedRelation: "destinations"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "admin_list_settlements":
{ Args: { "p_agency_id"?: string,"p_from"?: string,"p_limit"?: number,"p_offset"?: number,"p_status"?: string,"p_to"?: string }; Returns: {
              "agency_id": string,"agency_name": string,"amount_piasters": number,"booking_id": string,"booking_refunded_at": string,"commission_piasters": number,"departs_at": string,"eligible_at": string,"gross_piasters": number,"hold_reason": string,"id": string,"paid_on": string,"payout_reference": string,"reference": string,"status": string,"total_amount_piasters": number,"total_count": number,"trip_title": string
            }[]
                           },
"admin_payment_counts":
{ Args: Record<PropertyKey, never>; Returns: {
              "all_count": number,"failed": number,"paid": number,"pending": number,"refund_pending": number,"refunded": number
            }[]
                           },
"admin_search_bookings":
{ Args: { "p_agency_id"?: string,"p_customer"?: string,"p_from"?: string,"p_limit"?: number,"p_offset"?: number,"p_reference"?: string,"p_status"?: string,"p_to"?: string,"p_trip_id"?: string }; Returns: {
              "adults": number,"agency_id": string,"agency_name": string,"children": number,"created_at": string,"departs_at": string,"expired": boolean,"id": string,"latest_payment_status": string,"reference": string,"status": string,"total_count": number,"total_piasters": number,"trip_id": string,"trip_title": string
            }[]
                           },
"create_departures":
{ Args: { "p_adult_price"?: number,"p_child_price"?: number,"p_dates": (string)[],"p_local_time": string,"p_seats": number,"p_trip_id": string }; Returns: {
              "adult_price_piasters": number | null,
"allocated_seats": number,
"cancelled_at": string | null,
"child_price_piasters": number | null,
"created_at": string,
"created_by": string | null,
"departs_at": string,
"id": string,
"status": string,
"trip_id": string,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "departures"
        isOneToOne: false
        isSetofReturn: true
      } },
"update_departure":
{ Args: { "p_adult_price"?: number,"p_child_price"?: number,"p_id": string,"p_local_date": string,"p_local_time": string,"p_seats": number }; Returns: {
              "adult_price_piasters": number | null,
"allocated_seats": number,
"cancelled_at": string | null,
"child_price_piasters": number | null,
"created_at": string,
"created_by": string | null,
"departs_at": string,
"id": string,
"status": string,
"trip_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "departures"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_settlements":
{ Args: { "p_action": string,"p_ids": (string)[],"p_paid_on"?: string,"p_reason"?: string,"p_reference"?: string }; Returns: {
              "id": string,"status": string
            }[]
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "api": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const

