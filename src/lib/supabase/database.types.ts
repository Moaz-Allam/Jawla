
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
            "admin_trip_departures":
{ Args: { "p_trip_id": string }; Returns: {
              "allocated_seats": number,"available_seats": number,"cancelled_at": string,"confirmed_seats": number,"departed": boolean,"departs_at": string,"held_seats": number,"id": string,"status": string
            }[]
                           },
"checkout_cancel_hold":
{ Args: { "p_booking_id": string }; Returns: boolean
                           },
"checkout_create_hold":
{ Args: { "p_adults": number,"p_analytics_id"?: string,"p_children": number,"p_client_hash": string,"p_commission_bps": number,"p_cutoff_hours": number,"p_departure_id": string,"p_free_cancellation_hours": number,"p_hold_minutes": number,"p_locale": string,"p_max_active_holds": number,"p_max_travelers": number }; Returns: {
              "booking_id": string,"booking_reference": string,"expires_at": string
            }[]
                           },
"checkout_save_details":
{ Args: { "p_booking_id": string,"p_email": string,"p_nationality": string,"p_phone": string,"p_travelers": Json }; Returns: undefined
                           },
"consume_rate_limit":
{ Args: { "p_key": string,"p_max": number,"p_window_seconds": number }; Returns: number
                           },
"trip_departures":
{ Args: { "p_cutoff_hours": number,"p_trip_id": string }; Returns: {
              "available_seats": number,"departs_at": string,"id": string
            }[]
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
                    "about": string | null,"created_at": string,"created_by": string | null,"disabled_at": string | null,"disabled_reason": string | null,"founded_year": number | null,"id": string,"logo_path": string | null,"name": string,"name_ar": string | null,"office_area": string | null,"slug": string,"updated_at": string
                  }
                  Insert: {
                    "about"?: string | null,"created_at"?: string,"created_by"?: string | null,"disabled_at"?: string | null,"disabled_reason"?: string | null,"founded_year"?: number | null,"id"?: string,"logo_path"?: string | null,"name": string,"name_ar"?: string | null,"office_area"?: string | null,"slug": string,"updated_at"?: string
                  }
                  Update: {
                    "about"?: string | null,"created_at"?: string,"created_by"?: string | null,"disabled_at"?: string | null,"disabled_reason"?: string | null,"founded_year"?: number | null,"id"?: string,"logo_path"?: string | null,"name"?: string,"name_ar"?: string | null,"office_area"?: string | null,"slug"?: string,"updated_at"?: string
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
                },"booking_travelers": {
                  Row: {
                    "booking_id": string,"created_at": string,"full_name": string,"id": string,"position": number,"type": string
                  }
                  Insert: {
                    "booking_id": string,"created_at"?: string,"full_name": string,"id"?: string,"position": number,"type": string
                  }
                  Update: {
                    "booking_id"?: string,"created_at"?: string,"full_name"?: string,"id"?: string,"position"?: number,"type"?: string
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
                    "adult_price_piasters": number,"adults": number,"agency_id": string,"analytics_id": string | null,"cancellation_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"child_price_piasters": number,"children": number,"client_hash": string | null,"commission_bps": number,"confirmation_email_sent_at": string | null,"confirmed_at": string | null,"created_at": string,"currency": string,"departs_at": string,"departure_id": string,"details_erased_at": string | null,"free_cancellation_hours": number,"hold_expires_at": string,"hold_extended": boolean,"id": string,"lead_email": string | null,"lead_nationality": string | null,"lead_phone": string | null,"locale": string,"mandatory_fees": NonNullable<Json>,"ops_email_sent_at": string | null,"reference": string,"refund_email_sent_at": string | null,"seats": number | null,"status": string,"token_version": number,"total_piasters": number,"trip_id": string,"updated_at": string
                  }
                  Insert: {
                    "adult_price_piasters": number,"adults": number,"agency_id": string,"analytics_id"?: string | null,"cancellation_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"child_price_piasters": number,"children": number,"client_hash"?: string | null,"commission_bps": number,"confirmation_email_sent_at"?: string | null,"confirmed_at"?: string | null,"created_at"?: string,"currency"?: string,"departs_at": string,"departure_id": string,"details_erased_at"?: string | null,"free_cancellation_hours": number,"hold_expires_at": string,"hold_extended"?: boolean,"id"?: string,"lead_email"?: string | null,"lead_nationality"?: string | null,"lead_phone"?: string | null,"locale": string,"mandatory_fees"?: NonNullable<Json>,"ops_email_sent_at"?: string | null,"reference": string,"refund_email_sent_at"?: string | null,"seats"?: never,"status": string,"token_version"?: number,"total_piasters": number,"trip_id": string,"updated_at"?: string
                  }
                  Update: {
                    "adult_price_piasters"?: number,"adults"?: number,"agency_id"?: string,"analytics_id"?: string | null,"cancellation_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"child_price_piasters"?: number,"children"?: number,"client_hash"?: string | null,"commission_bps"?: number,"confirmation_email_sent_at"?: string | null,"confirmed_at"?: string | null,"created_at"?: string,"currency"?: string,"departs_at"?: string,"departure_id"?: string,"details_erased_at"?: string | null,"free_cancellation_hours"?: number,"hold_expires_at"?: string,"hold_extended"?: boolean,"id"?: string,"lead_email"?: string | null,"lead_nationality"?: string | null,"lead_phone"?: string | null,"locale"?: string,"mandatory_fees"?: NonNullable<Json>,"ops_email_sent_at"?: string | null,"reference"?: string,"refund_email_sent_at"?: string | null,"seats"?: never,"status"?: string,"token_version"?: number,"total_piasters"?: number,"trip_id"?: string,"updated_at"?: string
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
      foreignKeyName: "bookings_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"departures": {
                  Row: {
                    "allocated_seats": number,"cancelled_at": string | null,"created_at": string,"created_by": string | null,"departs_at": string,"id": string,"status": string,"trip_id": string,"updated_at": string
                  }
                  Insert: {
                    "allocated_seats": number,"cancelled_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"departs_at": string,"id"?: string,"status"?: string,"trip_id": string,"updated_at"?: string
                  }
                  Update: {
                    "allocated_seats"?: number,"cancelled_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"departs_at"?: string,"id"?: string,"status"?: string,"trip_id"?: string,"updated_at"?: string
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
                    "created_at": string,"created_by": string | null,"id": string,"name": string,"slug": string,"updated_at": string
                  }
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"slug": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"slug"?: string,"updated_at"?: string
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
                },"trip_media": {
                  Row: {
                    "byte_size": number,"caption": string | null,"created_at": string,"created_by": string | null,"height": number,"id": string,"kind": string,"position": number,"poster_path": string | null,"storage_path": string,"trip_id": string,"width": number
                  }
                  Insert: {
                    "byte_size"?: number,"caption"?: string | null,"created_at"?: string,"created_by"?: string | null,"height": number,"id"?: string,"kind": string,"position"?: number,"poster_path"?: string | null,"storage_path": string,"trip_id": string,"width": number
                  }
                  Update: {
                    "byte_size"?: number,"caption"?: string | null,"created_at"?: string,"created_by"?: string | null,"height"?: number,"id"?: string,"kind"?: string,"position"?: number,"poster_path"?: string | null,"storage_path"?: string,"trip_id"?: string,"width"?: number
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
                },"trips": {
                  Row: {
                    "agency_id": string,"child_max_age": number | null,"child_price_per_person_piasters": number | null,"created_at": string,"created_by": string | null,"description": string | null,"destination_id": string,"duration_days": number | null,"duration_hours": number | null,"duration_nights": number | null,"extra_costs": NonNullable<Json>,"first_published_at": string | null,"id": string,"incl_accommodation": string | null,"incl_entry_tickets": string | null,"incl_equipment": string | null,"incl_guide": string | null,"incl_meals": string | null,"incl_transport": string | null,"included_other": (string)[],"itinerary": NonNullable<Json>,"not_included_other": (string)[],"pickup_area": string | null,"pickup_instructions": string | null,"price_per_person_piasters": number | null,"published_at": string | null,"slug": string,"status": string,"summary": string | null,"title": string,"updated_at": string
                  }
                  Insert: {
                    "agency_id": string,"child_max_age"?: number | null,"child_price_per_person_piasters"?: number | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"destination_id": string,"duration_days"?: number | null,"duration_hours"?: number | null,"duration_nights"?: number | null,"extra_costs"?: NonNullable<Json>,"first_published_at"?: string | null,"id"?: string,"incl_accommodation"?: string | null,"incl_entry_tickets"?: string | null,"incl_equipment"?: string | null,"incl_guide"?: string | null,"incl_meals"?: string | null,"incl_transport"?: string | null,"included_other"?: (string)[],"itinerary"?: NonNullable<Json>,"not_included_other"?: (string)[],"pickup_area"?: string | null,"pickup_instructions"?: string | null,"price_per_person_piasters"?: number | null,"published_at"?: string | null,"slug": string,"status"?: string,"summary"?: string | null,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "agency_id"?: string,"child_max_age"?: number | null,"child_price_per_person_piasters"?: number | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"destination_id"?: string,"duration_days"?: number | null,"duration_hours"?: number | null,"duration_nights"?: number | null,"extra_costs"?: NonNullable<Json>,"first_published_at"?: string | null,"id"?: string,"incl_accommodation"?: string | null,"incl_entry_tickets"?: string | null,"incl_equipment"?: string | null,"incl_guide"?: string | null,"incl_meals"?: string | null,"incl_transport"?: string | null,"included_other"?: (string)[],"itinerary"?: NonNullable<Json>,"not_included_other"?: (string)[],"pickup_area"?: string | null,"pickup_instructions"?: string | null,"price_per_person_piasters"?: number | null,"published_at"?: string | null,"slug"?: string,"status"?: string,"summary"?: string | null,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trips_agency_id_fkey"
      columns: ["agency_id"]
isOneToOne: false
      referencedRelation: "agencies"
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
            "create_departures":
{ Args: { "p_dates": (string)[],"p_local_time": string,"p_seats": number,"p_trip_id": string }; Returns: {
              "allocated_seats": number,
"cancelled_at": string | null,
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
{ Args: { "p_id": string,"p_local_date": string,"p_local_time": string,"p_seats": number }; Returns: {
              "allocated_seats": number,
"cancelled_at": string | null,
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
      } }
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

