// Generated from the Supabase schema. Regenerate with `pnpm db:types` (needs a
// Supabase access token) or via the Supabase dashboard/MCP. Do not edit by hand.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

/** Compact table type for Phase 3+ tables: exact rows, partial inserts/updates. */
type Tbl<R> = { Row: R; Insert: Partial<R>; Update: Partial<R>; Relationships: [] };
type SupplierStatus = "not_assessed" | "approved" | "conditional" | "suspended";

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "17.1";
  };
  public: {
    Tables: {
      audit_logs: {
        Row: {
          action: string;
          actor_id: string | null;
          changes: NonNullable<Json>;
          entity_id: string | null;
          entity_type: string;
          id: number;
          occurred_at: string;
          organisation_id: string | null;
        };
        Insert: {
          action: string;
          actor_id?: string | null;
          changes?: NonNullable<Json>;
          entity_id?: string | null;
          entity_type: string;
          id?: never;
          occurred_at?: string;
          organisation_id?: string | null;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          changes?: NonNullable<Json>;
          entity_id?: string | null;
          entity_type?: string;
          id?: never;
          occurred_at?: string;
          organisation_id?: string | null;
        };
        Relationships: [];
      };
      business_templates: {
        Row: {
          business_type: string;
          dashboard_widgets: NonNullable<Json>;
          name: string;
          recommended_modules: string[];
          sort_order: number;
        };
        Insert: {
          business_type: string;
          dashboard_widgets?: NonNullable<Json>;
          name: string;
          recommended_modules?: string[];
          sort_order?: number;
        };
        Update: {
          business_type?: string;
          dashboard_widgets?: NonNullable<Json>;
          name?: string;
          recommended_modules?: string[];
          sort_order?: number;
        };
        Relationships: [];
      };
      deleted_members: {
        Row: {
          deleted_at: string;
          deleted_by: string | null;
          deleted_by_name: string | null;
          email: string | null;
          erase_tried_on: string | null;
          full_name: string;
          id: string;
          joined_at: string | null;
          membership_id: string;
          organisation_id: string;
          properties: string[];
          reason: string | null;
          restored_at: string | null;
          role_name: string | null;
          retain_until: string;
          user_id: string;
        };
        Insert: {
          deleted_at?: string;
          deleted_by?: string | null;
          deleted_by_name?: string | null;
          email?: string | null;
          erase_tried_on?: string | null;
          full_name: string;
          id?: string;
          joined_at?: string | null;
          membership_id: string;
          organisation_id: string;
          properties?: string[];
          reason?: string | null;
          restored_at?: string | null;
          role_name?: string | null;
          retain_until: string;
          user_id: string;
        };
        Update: {
          deleted_at?: string;
          deleted_by?: string | null;
          deleted_by_name?: string | null;
          email?: string | null;
          erase_tried_on?: string | null;
          full_name?: string;
          id?: string;
          joined_at?: string | null;
          membership_id?: string;
          organisation_id?: string;
          properties?: string[];
          reason?: string | null;
          restored_at?: string | null;
          role_name?: string | null;
          retain_until?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      departments: {
        Row: {
          archived_at: string | null;
          colour: string;
          created_at: string;
          id: string;
          kind: string;
          location_id: string | null;
          name: string;
          organisation_id: string;
          updated_at: string;
        };
        Insert: {
          archived_at?: string | null;
          colour?: string;
          created_at?: string;
          id?: string;
          kind?: string;
          location_id?: string | null;
          name: string;
          organisation_id: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          colour?: string;
          created_at?: string;
          id?: string;
          kind?: string;
          location_id?: string | null;
          name?: string;
          organisation_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      employee_assignments: {
        Row: {
          added_from_elsewhere: boolean;
          created_at: string;
          department_id: string | null;
          id: string;
          is_main_department: boolean;
          is_primary: boolean;
          job_position_id: string | null;
          job_title: string | null;
          location_id: string;
          membership_id: string;
          organisation_id: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          department_id?: string | null;
          id?: string;
          is_main_department?: boolean;
          is_primary?: boolean;
          job_title?: string | null;
          location_id: string;
          membership_id: string;
          organisation_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          department_id?: string | null;
          id?: string;
          is_main_department?: boolean;
          is_primary?: boolean;
          job_title?: string | null;
          location_id?: string;
          membership_id?: string;
          organisation_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      /** Martyn's Law: a site's expected capacity, drill interval and linked pack (written only by mlaw_* functions). */
      mlaw_sites: {
        Row: {
          location_id: string;
          organisation_id: string;
          expected_capacity: number | null;
          capacity_note: string | null;
          drill_every_months: number;
          sop_ids: string[];
          drill_template_ids: string[];
          pack_created_at: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      /** Martyn's Law: the business's own log of SIA notifications (written only by mlaw_record_notice). */
      mlaw_sia_notices: {
        Row: {
          id: string;
          organisation_id: string;
          location_id: string;
          notified_on: string;
          reason: "became_responsible" | "details_changed" | "no_longer_responsible";
          note: string | null;
          created_at: string;
          created_by: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      /** Recipe costing: portions made and target GP per Allergens recipe (written only by rc_save_costing). */
      rc_costings: {
        Row: {
          recipe_id: string;
          organisation_id: string;
          yield_portions: number;
          target_gp_pct: number;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      /** Recipe costing: what goes into a costed recipe (written only by rc_save_costing). */
      rc_lines: {
        Row: {
          id: string;
          organisation_id: string;
          recipe_id: string;
          st_item_id: string | null;
          sub_recipe_id: string | null;
          quantity: number;
          unit: string;
          note: string | null;
          sort_order: number;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      /** Recipe costing: selling price per site including VAT (written only by rc_save_price). */
      rc_prices: {
        Row: {
          recipe_id: string;
          location_id: string;
          organisation_id: string;
          price_pence: number;
          vat_rate: number;
          cost_at_set: number | null;
          set_at: string;
          set_by: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      /** First 90 days: a new starter's buddy (written only by ns_set_buddy). */
      ns_plans: {
        Row: {
          membership_id: string;
          organisation_id: string;
          buddy_membership_id: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      /** First 90 days: day 7/30/60/90 check-ins (written only by ns_record_checkin). */
      ns_checkins: {
        Row: {
          id: string;
          organisation_id: string;
          membership_id: string;
          day: number;
          rating: "good" | "some_concerns" | "worried";
          note: string | null;
          done_at: string;
          done_by: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      header_backgrounds: {
        Row: {
          background: string;
          organisation_id: string;
          photo_path: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      invitations: {
        Row: {
          accepted_at: string | null;
          accepted_by: string | null;
          additional_department_ids: string[];
          created_at: string;
          department_id: string | null;
          email: string;
          expires_at: string;
          full_name: string | null;
          id: string;
          invited_by: string | null;
          job_position_id: string | null;
          location_id: string | null;
          organisation_id: string;
          revoked_at: string | null;
          role_id: string;
          starts_on: string | null;
        };
        Insert: {
          additional_department_ids?: string[];
          department_id?: string | null;
          email: string;
          expires_at?: string;
          full_name?: string | null;
          job_position_id?: string | null;
          location_id?: string | null;
          organisation_id: string;
          role_id: string;
          starts_on?: string | null;
          token_hash: string;
        };
        Update: {
          revoked_at?: string | null;
        };
        Relationships: [];
      };
      locations: {
        Row: {
          address_line1: string | null;
          address_line2: string | null;
          archived_at: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          name: string;
          nation: string | null;
          organisation_id: string;
          phone: string | null;
          postcode: string | null;
          timezone: string;
          town: string | null;
          updated_at: string;
        };
        Insert: {
          address_line1?: string | null;
          address_line2?: string | null;
          archived_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name: string;
          nation: string | null;
          organisation_id: string;
          phone?: string | null;
          postcode?: string | null;
          timezone?: string;
          town?: string | null;
          updated_at?: string;
        };
        Update: {
          address_line1?: string | null;
          address_line2?: string | null;
          archived_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name?: string;
          nation?: string | null;
          organisation_id?: string;
          phone?: string | null;
          postcode?: string | null;
          timezone?: string;
          town?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      memberships: {
        Row: {
          created_at: string;
          deleted_at: string | null;
          starts_on: string | null;
          ends_on: string | null;
          id: string;
          joined_at: string;
          organisation_id: string;
          role_id: string;
          status: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          deleted_at?: string | null;
          starts_on?: string | null;
          ends_on?: string | null;
          id?: string;
          joined_at?: string;
          organisation_id: string;
          role_id: string;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          deleted_at?: string | null;
          starts_on?: string | null;
          ends_on?: string | null;
          id?: string;
          joined_at?: string;
          organisation_id?: string;
          role_id?: string;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "memberships_organisation_id_fkey";
            columns: ["organisation_id"];
            isOneToOne: false;
            referencedRelation: "organisations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "memberships_role_id_organisation_id_fkey";
            columns: ["role_id", "organisation_id"];
            isOneToOne: false;
            referencedRelation: "roles";
            referencedColumns: ["id", "organisation_id"];
          },
          {
            foreignKeyName: "memberships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      modules: {
        Row: {
          category: string;
          created_at: string;
          department_scoped: boolean;
          depends_on: string[];
          description: string;
          key: string;
          name: string;
          sort_order: number;
          status: string;
        };
        Insert: {
          category: string;
          created_at?: string;
          department_scoped?: boolean;
          depends_on?: string[];
          description: string;
          key: string;
          name: string;
          sort_order?: number;
          status?: string;
        };
        Update: {
          category?: string;
          created_at?: string;
          department_scoped?: boolean;
          depends_on?: string[];
          description?: string;
          key?: string;
          name?: string;
          sort_order?: number;
          status?: string;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          body: string | null;
          created_at: string;
          id: string;
          kind: string;
          link: string | null;
          organisation_id: string;
          read_at: string | null;
          pushed_at: string | null;
          recipient_id: string;
          title: string;
        };
        Insert: {
          body?: string | null;
          created_at?: string;
          id?: string;
          kind: string;
          link?: string | null;
          organisation_id: string;
          read_at?: string | null;
          recipient_id: string;
          title: string;
        };
        Update: {
          body?: string | null;
          created_at?: string;
          id?: string;
          kind?: string;
          link?: string | null;
          organisation_id?: string;
          read_at?: string | null;
          recipient_id?: string;
          title?: string;
        };
        Relationships: [];
      };
      organisation_modules: {
        Row: {
          disabled_at: string | null;
          enabled_at: string;
          enabled_by: string | null;
          module_key: string;
          organisation_id: string;
          updated_at: string;
        };
        Insert: {
          disabled_at?: string | null;
          enabled_at?: string;
          enabled_by?: string | null;
          module_key: string;
          organisation_id: string;
          updated_at?: string;
        };
        Update: {
          disabled_at?: string | null;
          enabled_at?: string;
          enabled_by?: string | null;
          module_key?: string;
          organisation_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      organisations: {
        Row: {
          app_colours: Json | null;
          archived_at: string | null;
          business_types: string[];
          country_code: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          is_demo: boolean;
          demo_expires_at: string | null;
          dashboard_widgets: string[];
          food_safety_retention_months: number | null;
          refusal_text_months: number;
          id: string;
          locale: string;
          name: string;
          onboarding_completed_at: string | null;
          slug: string;
          suspended_at: string | null;
          suspended_reason: string | null;
          timezone: string;
          updated_at: string;
        };
        Insert: {
          app_colours?: Json | null;
          archived_at?: string | null;
          business_types?: string[];
          country_code?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          is_demo?: boolean;
          demo_expires_at?: string | null;
          dashboard_widgets?: string[];
          food_safety_retention_months?: number | null;
          refusal_text_months?: number;
          id?: string;
          locale?: string;
          name: string;
          onboarding_completed_at?: string | null;
          slug: string;
          timezone?: string;
          updated_at?: string;
        };
        Update: {
          app_colours?: Json | null;
          archived_at?: string | null;
          business_types?: string[];
          country_code?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          dashboard_widgets?: string[];
          food_safety_retention_months?: number | null;
          refusal_text_months?: number;
          id?: string;
          locale?: string;
          name?: string;
          onboarding_completed_at?: string | null;
          slug?: string;
          suspended_at?: string | null;
          suspended_reason?: string | null;
          timezone?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      outlets: {
        Row: {
          archived_at: string | null;
          created_at: string;
          department_id: string | null;
          id: string;
          location_id: string;
          name: string;
          organisation_id: string;
          updated_at: string;
        };
        Insert: {
          archived_at?: string | null;
          created_at?: string;
          department_id?: string | null;
          id?: string;
          location_id: string;
          name: string;
          organisation_id: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          created_at?: string;
          department_id?: string | null;
          id?: string;
          location_id?: string;
          name?: string;
          organisation_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      permissions: {
        Row: {
          created_at: string;
          description: string;
          key: string;
          module_key: string | null;
        };
        Insert: {
          created_at?: string;
          description: string;
          key: string;
          module_key?: string | null;
        };
        Update: {
          created_at?: string;
          description?: string;
          key?: string;
          module_key?: string | null;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          avatar_path: string | null;
          created_at: string;
          email: string | null;
          full_name: string | null;
          id: string;
          preferred_locale: string;
          preferred_name: string | null;
          updated_at: string;
        };
        Insert: {
          avatar_path?: string | null;
          created_at?: string;
          email?: string | null;
          full_name?: string | null;
          id: string;
          preferred_locale?: string;
          preferred_name?: string | null;
          updated_at?: string;
        };
        Update: {
          avatar_path?: string | null;
          created_at?: string;
          email?: string | null;
          full_name?: string | null;
          id?: string;
          preferred_locale?: string;
          preferred_name?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      role_permissions: {
        Row: {
          created_at: string;
          organisation_id: string;
          permission_key: string;
          role_id: string;
        };
        Insert: {
          created_at?: string;
          organisation_id: string;
          permission_key: string;
          role_id: string;
        };
        Update: {
          created_at?: string;
          organisation_id?: string;
          permission_key?: string;
          role_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "role_permissions_role_id_organisation_id_fkey";
            columns: ["role_id", "organisation_id"];
            isOneToOne: false;
            referencedRelation: "roles";
            referencedColumns: ["id", "organisation_id"];
          },
        ];
      };
      role_template_permissions: {
        Row: {
          permission_key: string;
          role_key: string;
        };
        Insert: {
          permission_key: string;
          role_key: string;
        };
        Update: {
          permission_key?: string;
          role_key?: string;
        };
        Relationships: [];
      };
      role_templates: {
        Row: {
          description: string;
          key: string;
          name: string;
          sort_order: number;
        };
        Insert: {
          description: string;
          key: string;
          name: string;
          sort_order?: number;
        };
        Update: {
          description?: string;
          key?: string;
          name?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      roles: {
        Row: {
          archived_at: string | null;
          created_at: string;
          description: string | null;
          id: string;
          is_system: boolean;
          key: string;
          name: string;
          organisation_id: string;
          updated_at: string;
        };
        Insert: {
          archived_at?: string | null;
          created_at?: string;
          description?: string | null;
          id?: string;
          is_system?: boolean;
          key: string;
          name: string;
          organisation_id: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          created_at?: string;
          description?: string | null;
          id?: string;
          is_system?: boolean;
          key?: string;
          name?: string;
          organisation_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      subscription_entitlements: {
        Row: {
          created_at: string;
          created_by: string | null;
          external_ref: string | null;
          id: string;
          kind: string;
          limit_key: string | null;
          limit_value: number | null;
          module_key: string | null;
          note: string | null;
          organisation_id: string;
          package_key: string | null;
          source: string;
          start_applied_at: string | null;
          updated_at: string;
          valid_from: string;
          valid_to: string | null;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          external_ref?: string | null;
          id?: string;
          kind: string;
          limit_key?: string | null;
          limit_value?: number | null;
          module_key?: string | null;
          note?: string | null;
          organisation_id: string;
          package_key?: string | null;
          source: string;
          start_applied_at?: string | null;
          updated_at?: string;
          valid_from?: string;
          valid_to?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          external_ref?: string | null;
          id?: string;
          kind?: string;
          limit_key?: string | null;
          limit_value?: number | null;
          module_key?: string | null;
          note?: string | null;
          organisation_id?: string;
          package_key?: string | null;
          source?: string;
          start_applied_at?: string | null;
          updated_at?: string;
          valid_from?: string;
          valid_to?: string | null;
        };
        Relationships: [];
      };
      // ---- Phase 8E follow-up: acceptance of the legal pages ----
      plans: Tbl<{
        key: string;
        name: string;
        module_keys: string[];
        archived_at: string | null;
        created_at: string;
        updated_at: string;
      }>;
      department_modules: Tbl<{ organisation_id: string; department_id: string; module_key: string; created_at: string }>;
      legal_acceptances: Tbl<{
        id: string; user_id: string | null; organisation_id: string | null;
        document: "terms-of-service" | "data-processing-agreement" | "acceptable-use-policy";
        version: string; accepted_at: string;
      }>;
      // ---- Phase 3 (rows typed exactly; inserts/updates are partial — the database validates) ----
      checklist_templates: Tbl<{
        id: string; organisation_id: string; location_id: string | null; department_id: string | null; name: string;
        description: string | null; category: string; frequency: string; weekdays: number[];
        due_time: string | null; current_version_id: string | null; archived_at: string | null;
        created_by: string | null; created_at: string; updated_at: string;
      }>;
      checklist_template_versions: Tbl<{
        id: string; organisation_id: string; template_id: string; version_no: number;
        created_by: string | null; created_at: string;
      }>;
      checklist_items: Tbl<{
        id: string; organisation_id: string; version_id: string; position: number; kind: string;
        label: string; required: boolean; min_value: number | null; max_value: number | null;
        unit: string | null; guidance: string | null;
      }>;
      checklist_runs: Tbl<{
        id: string; organisation_id: string; location_id: string; template_id: string; version_id: string;
        run_date: string; is_scheduled: boolean; status: string; started_by: string | null;
        started_at: string; completed_by: string | null; completed_at: string | null;
      }>;
      checklist_responses: Tbl<{
        id: string; client_id: string; organisation_id: string; run_id: string; item_id: string;
        value_bool: boolean | null; value_text: string | null; value_number: number | null;
        photo_path: string | null; comment: string | null; is_out_of_range: boolean;
        responded_by: string | null; responded_at: string; received_at: string;
      }>;
      corrective_actions: Tbl<{
        id: string; organisation_id: string; location_id: string | null; source_type: string;
        source_id: string | null; title: string; details: string | null; status: string;
        due_at: string | null; resolution: string | null; resolved_by: string | null;
        resolved_at: string | null; created_by: string | null; created_at: string;
      }>;
      tasks: Tbl<{
        id: string; organisation_id: string; location_id: string | null; department_id: string | null; title: string;
        description: string | null; priority: string; due_at: string | null; assignee_id: string | null;
        assigned_role_id: string | null; recurrence: string; status: string; completed_by: string | null;
        completed_at: string | null; source_type: string; source_id: string | null;
        created_by: string | null; created_at: string; updated_at: string;
      }>;
      task_comments: Tbl<{
        id: string; organisation_id: string; task_id: string; author_id: string; body: string; created_at: string;
      }>;
      handovers: Tbl<{
        id: string; organisation_id: string; location_id: string; department_id: string | null;
        shift_label: string; notes: string | null; author_id: string | null; submitted_at: string;
        acknowledged_by: string | null; acknowledged_at: string | null;
      }>;
      handover_items: Tbl<{
        id: string; organisation_id: string; handover_id: string; kind: string; body: string;
        severity: string; status: string; resolved_by: string | null; resolved_at: string | null;
        converted_task_id: string | null; created_at: string;
      }>;
      shifts: Tbl<{
        id: string; organisation_id: string; location_id: string; department_id: string | null;
        membership_id: string | null; starts_at: string; ends_at: string; break_minutes: number;
        role_label: string | null; notes: string | null; status: string; published_at: string | null;
        created_by: string | null; created_at: string; updated_at: string; break_start: string | null;
        is_training: boolean; changed_since_publish: boolean; published_version: Json | null;
        previous_version: Json | null; required_skill_id: string | null;
      }>;
      shift_history: Tbl<{
        id: string; organisation_id: string; location_id: string; shift_id: string; action: string;
        before: Json | null; after: Json | null; membership_id: string | null; shift_starts_at: string;
        was_published: boolean; changed_by: string | null; changed_at: string; announced_at: string | null;
        withdrawn_at: string | null;
      }>;
      rota_publications: Tbl<{
        id: string; organisation_id: string; location_id: string; week_start: string; published_by: string | null;
        published_at: string; new_count: number; changed_count: number; cancelled_count: number; snapshot: Json;
      }>;
      rota_overrides: Tbl<{
        id: string; organisation_id: string; location_id: string; shift_id: string | null;
        membership_id: string | null; shift_date: string | null; rule: string; detail: string | null;
        reason: string; context: string; overridden_by: string | null; overridden_at: string;
        department_id: string | null;
      }>;
      clock_settings: Tbl<{
        location_id: string; organisation_id: string; method: string; latitude: number | null;
        longitude: number | null; radius_m: number; qr_token: string; kiosk_created_at: string | null; updated_at: string;
        auto_approve: boolean; auto_approve_minutes: number;
        kiosk_failed: number; kiosk_locked_until: string | null;
        kiosk_recent_failed: number; kiosk_recent_since: string | null; kiosk_pauses: number;
      }>;
      clock_photos: Tbl<{
        id: string; organisation_id: string; location_id: string; membership_id: string;
        entry_id: string | null; kind: string; taken_at: string; path: string | null;
        no_photo_reason: string | null; purged_at: string | null;
      }>;
      time_entries: Tbl<{
        id: string; organisation_id: string; location_id: string; membership_id: string; shift_id: string | null;
        clock_in_at: string; clock_out_at: string | null; method: string;
        in_latitude: number | null; in_longitude: number | null; in_accuracy_m: number | null;
        in_distance_m: number | null; in_outside: boolean;
        out_latitude: number | null; out_longitude: number | null; out_accuracy_m: number | null;
        out_distance_m: number | null; out_outside: boolean;
        break_minutes_override: number | null; status: string;
        original_clock_in_at: string | null; original_clock_out_at: string | null;
        edited_by: string | null; edited_at: string | null; manager_note: string | null;
        approved_by: string | null; approved_at: string | null; created_at: string; auto_approved: boolean;
        no_clock_out: boolean;
      }>;
      time_entry_reopenings: Tbl<{
        id: string; organisation_id: string; entry_id: string; reason: string; reopened_by: string | null;
        reopened_at: string; clock_in_at: string; clock_out_at: string; break_minutes: number;
        manager_note: string | null; approved_by: string | null; approved_at: string | null;
        auto_approved: boolean; exported_at: string | null;
      }>;
      time_breaks: Tbl<{
        id: string; organisation_id: string; entry_id: string; started_at: string; ended_at: string | null;
      }>;
      shift_swaps: Tbl<{
        id: string; organisation_id: string; shift_id: string; from_membership_id: string;
        to_membership_id: string | null; taker_membership_id: string | null; return_shift_id: string | null;
        note: string | null; status: string; decided_by: string | null; decided_at: string | null; created_at: string;
      }>;
      rota_settings: Tbl<{
        organisation_id: string; swaps_need_approval: boolean; leave_year_start_month: number;
        default_leave_days: number; updated_at: string; bank_holiday_region: string; leave_day_hours: number;
        availability_needs_approval: boolean; validation_rules: Json; covers_per_labour_hour: number | null;
        rolled_up_holiday_pay: boolean; holiday_pay_period: "weekly" | "monthly";
        reminder_hours: number; late_alert_minutes: number; notice_window_hours: number;
      }>;
      rota_opening_hours: Tbl<{
        organisation_id: string; location_id: string; weekday: number; closed: boolean;
        opens_at: string | null; closes_at: string | null;
      }>;
      rota_time_bands: Tbl<{
        id: string; organisation_id: string; location_id: string; name: string; starts_at: string;
        ends_at: string; sort_order: number; created_at: string;
      }>;
      rota_budgets: Tbl<{
        organisation_id: string; location_id: string; week_start: string; hours_budget: number | null;
        cost_budget_pence: number | null; updated_by: string | null; updated_at: string;
      }>;
      rota_forecasts: Tbl<{
        organisation_id: string; location_id: string; day: string; covers: number | null;
        breakfast_covers: number | null; lunch_covers: number | null; dinner_covers: number | null;
        sales_pence: number | null; note: string | null; updated_by: string | null; updated_at: string;
      }>;
      sales_records: Tbl<{
        id: string; organisation_id: string; location_id: string; day: string; starts_at: string | null;
        stream: string; source: string; connection_id: string | null; net_pence: number | null;
        covers: number | null; transactions: number | null; note: string | null; entered_by: string | null;
        created_at: string; updated_at: string;
      }>;
      rota_change_notices: Tbl<{
        id: string; organisation_id: string; location_id: string; department_id: string | null;
        shift_id: string; membership_id: string; kind: "new" | "changed" | "added" | "removed" | "cancelled";
        shift_starts_at: string; shift_ends_at: string; new_starts_at: string | null; new_ends_at: string | null;
        told_by: string | null; told_at: string; notice_minutes: number;
      }>;
      weather_forecasts: Tbl<{
        organisation_id: string; location_id: string; day: string; symbol_code: number | null;
        max_c: number | null; min_c: number | null; wind_mph: number | null; gust_mph: number | null; fetched_at: string;
      }>;
      rota_events: Tbl<{
        id: string; organisation_id: string; location_id: string; kind: string; name: string;
        starts_on: string; ends_on: string; note: string | null; created_by: string | null; created_at: string;
      }>;
      rota_comments: Tbl<{
        id: string; organisation_id: string; location_id: string; day: string; membership_id: string | null;
        body: string; author_id: string; created_at: string;
      }>;
      rota_regular_shifts: Tbl<{
        id: string; organisation_id: string; location_id: string; membership_id: string;
        department_id: string | null; weekday: number; start_time: string; end_time: string;
        break_minutes: number; role_label: string | null; every_weeks: number; anchor_week: string;
        starts_on: string; ends_on: string | null; created_by: string | null; created_at: string;
      }>;
      rota_week_locks: Tbl<{
        organisation_id: string; location_id: string; week_start: string; locked_by: string | null; locked_at: string;
      }>;
      rota_tags: Tbl<{
        id: string; organisation_id: string; name: string; colour: string;
        created_by: string | null; created_at: string;
      }>;
      rota_tag_members: Tbl<{
        organisation_id: string; tag_id: string; membership_id: string; created_at: string;
      }>;
      rota_days_off: Tbl<{
        id: string; organisation_id: string; membership_id: string; day: string;
        created_by: string | null; created_at: string;
      }>;
      leave_types: Tbl<{
        id: string; organisation_id: string; system_key: string | null; name: string; pay_type: string;
        pay_multiplier: number; uses_allowance: boolean; counts_as_worked: boolean; needs_approval: boolean;
        staff_can_request: boolean; attendance_kind: string | null; sort_order: number;
        archived_at: string | null; created_at: string; reason_required: boolean; reason_prompt: string | null;
      }>;
      bank_holidays: Tbl<{ id: string; organisation_id: string; holiday_on: string; name: string; created_at: string }>;
      rota_templates: Tbl<{
        id: string; organisation_id: string; location_id: string; name: string; created_by: string | null; created_at: string;
      }>;
      rota_template_shifts: Tbl<{
        id: string; organisation_id: string; template_id: string; weekday: number; start_time: string; end_time: string;
        break_minutes: number; break_start: string | null; membership_id: string | null; department_id: string | null;
        role_label: string | null; notes: string | null; is_training: boolean;
      }>;
      staffing_requirements: Tbl<{
        id: string; organisation_id: string; location_id: string; department_id: string | null; weekday: number;
        start_time: string; end_time: string; headcount: number; role_label: string | null; created_at: string;
      }>;
      shift_claims: Tbl<{
        id: string; organisation_id: string; shift_id: string; membership_id: string; status: string;
        decided_by: string | null; decided_at: string | null; created_at: string;
      }>;
      leave_requests: Tbl<{
        id: string; organisation_id: string; membership_id: string; kind: string; starts_on: string;
        ends_on: string; note: string | null; status: string; decision_note: string | null;
        decided_by: string | null; decided_at: string | null; created_at: string;
        leave_type_id: string; hours_per_day: number | null; recorded_by: string | null;
        start_time: string | null; end_time: string | null; department_id: string | null;
      }>;
      availability: Tbl<{
        id: string; organisation_id: string; membership_id: string; weekday: number | null;
        start_time: string | null; end_time: string | null; note: string | null; created_at: string;
        status: string; starts_on: string | null; ends_on: string | null; decided_by: string | null;
        decided_at: string | null; decision_note: string | null;
      }>;
      leave_request_events: Tbl<{
        id: string; organisation_id: string; membership_id: string;
        request_kind: "leave" | "unavailability"; request_id: string; event: string;
        actor_membership_id: string | null; note: string | null; internal: boolean; created_at: string;
      }>;
      birthdays: Tbl<{ membership_id: string; organisation_id: string; birth_day: number; birth_month: number; created_at: string }>;
      rota_people: Tbl<{
        membership_id: string; organisation_id: string; wtr_opt_out: boolean;
        opt_out_signed_on: string | null; contracted_hours: number | null; updated_at: string;
        leave_days: number | null; holiday_basis: "fixed" | "irregular" | null;
        working_days: number[] | null; leave_hours: number | null;
      }>;
      push_subscriptions: Tbl<{
        id: string; user_id: string; endpoint: string; p256dh: string; auth: string;
        user_agent: string | null; created_at: string; last_used_at: string | null;
      }>;
      mt_assets: Tbl<{
        id: string; organisation_id: string; location_id: string; name: string; category: string;
        make: string | null; model: string | null; serial_number: string | null;
        location_detail: string | null; purchased_on: string | null; warranty_until: string | null;
        service_interval_months: number | null; last_serviced_on: string | null;
        next_service_on: string | null; fs_equipment_id: string | null; contractor_name: string | null;
        contractor_phone: string | null; contractor_email: string | null; notes: string | null;
        archived_at: string | null; created_by: string | null; created_at: string; updated_at: string;
      }>;
      mt_jobs: Tbl<{
        id: string; organisation_id: string; location_id: string; asset_id: string | null;
        kind: "fault" | "service"; title: string; details: string | null;
        priority: "low" | "normal" | "high" | "urgent";
        status: "reported" | "assigned" | "waiting" | "fixed" | "cancelled";
        assigned_to: string | null; contractor: string | null; due_on: string | null;
        source_type: "manual" | "handover" | "incident" | "housekeeping"; source_id: string | null;
        photo_path: string | null; client_id: string | null; reported_by: string | null;
        reported_at: string; resolution: string | null; cost_pence: number | null;
        fixed_by: string | null; fixed_at: string | null; updated_at: string;
      }>;
      mt_job_costs: Tbl<{
        id: string; organisation_id: string; location_id: string; job_id: string;
        note_id: string | null; cost_pence: number; recorded_at: string;
      }>;
      mt_job_notes: Tbl<{
        id: string; organisation_id: string; job_id: string;
        kind: "note" | "status" | "assigned" | "priority" | "due"; meta: Json; body: string | null;
        author_id: string | null; created_at: string;
      }>;
      au_templates: Tbl<{
        id: string; organisation_id: string; location_id: string | null; name: string;
        description: string | null;
        category: "brand_standards" | "food_hygiene" | "health_safety" | "bar_cellar" | "housekeeping" | "people" | "other";
        pass_mark: number; frequency: "none" | "weekly" | "fortnightly" | "monthly" | "quarterly";
        current_version_id: string | null; archived_at: string | null; created_by: string | null;
        created_at: string; updated_at: string;
      }>;
      au_template_versions: Tbl<{
        id: string; organisation_id: string; template_id: string; version_no: number; pass_mark: number;
        created_by: string | null; created_at: string;
      }>;
      au_questions: Tbl<{
        id: string; organisation_id: string; version_id: string; position: number; section: string;
        label: string; guidance: string | null; weight: number; critical: boolean; photo_on_fail: boolean;
      }>;
      au_runs: Tbl<{
        id: string; organisation_id: string; location_id: string; template_id: string; version_id: string;
        status: "in_progress" | "submitted" | "approved" | "cancelled"; client_id: string | null;
        started_by: string | null; started_at: string; submitted_at: string | null; summary: string | null;
        points_possible: number | null; points_scored: number | null; score_pct: number | null;
        pass_mark: number | null; critical_failed: boolean | null; passed: boolean | null;
        approved_by: string | null; approved_at: string | null; approval_note: string | null;
        cancelled_by: string | null; cancelled_at: string | null;
      }>;
      au_answers: Tbl<{
        id: string; client_id: string; organisation_id: string; run_id: string; question_id: string;
        result: "pass" | "fail" | "na"; note: string | null; photo_path: string | null;
        action_owner: string | null; action_due_on: string | null; answered_by: string | null;
        answered_at: string; received_at: string;
      }>;
      au_actions: Tbl<{
        id: string; organisation_id: string; location_id: string; run_id: string; question_id: string;
        title: string; details: string | null; critical: boolean; assigned_to: string | null; due_on: string;
        status: "open" | "done" | "cancelled"; closed_note: string | null; photo_path: string | null;
        closed_by: string | null; closed_at: string | null; created_at: string; updated_at: string;
      }>;
      hk_room_types: Tbl<{
        id: string; organisation_id: string; location_id: string; name: string;
        clean_template_id: string | null; inspect_template_id: string | null; standard_minutes: number | null;
        archived_at: string | null; created_by: string | null; created_at: string; updated_at: string;
      }>;
      hk_rooms: Tbl<{
        id: string; organisation_id: string; location_id: string; room_type_id: string; number: string;
        floor: string | null; zone: string | null; department_id: string | null; external_ref: string | null;
        archived_at: string | null; created_by: string | null; created_at: string; updated_at: string;
      }>;
      hk_room_status: Tbl<{
        room_id: string; organisation_id: string; occupancy: string; cleanliness: string; service: string;
        priority: number; assigned_to: string | null; note: string | null; current_run_id: string | null;
        current_run_kind: "clean" | "inspect" | null; last_cleaned_at: string | null;
        last_inspected_at: string | null; updated_by: string | null; updated_at: string;
        service_job_id: string | null; service_since: string | null;
      }>;
      hk_room_events: Tbl<{
        id: string; organisation_id: string; room_id: string; kind: string; from_value: string | null;
        to_value: string | null; note: string | null; checklist_run_id: string | null; mt_job_id: string | null;
        client_id: string | null; actor_id: string | null; at: string;
      }>;
      guest_recoveries: Tbl<{
        incident_id: string; organisation_id: string; location_id: string; department_id: string | null;
        area: string; cause: string; recovery: string[]; cost_pence: number; outcome: string;
        handled_by: string | null; recorded_at: string; updated_at: string;
      }>;
      hk_settings: Tbl<{
        location_id: string; organisation_id: string; inspection_required: boolean; occupancy_by_view: boolean;
        check_in_time: string; updated_by: string | null; updated_at: string; lost_keep_days: number;
      }>;
      hk_lost_items: Tbl<{
        id: string; organisation_id: string; location_id: string; room_id: string | null; found_at: string;
        found_by: string | null; description: string; category: string; storage_location: string | null;
        status: string; dispose_after: string; closed_at: string | null; closed_by: string | null;
        close_note: string | null; client_id: string | null; created_at: string;
      }>;
      spa_settings: Tbl<{
        location_id: string; organisation_id: string; department_id: string | null; consult_enabled: boolean;
        consult_retention_months: number | null; dpia_signed_off_at: string | null; dpia_signed_off_by: string | null;
        consult_idle_minutes: number; updated_by: string | null; updated_at: string;
        default_turnover_minutes: number; guest_retention_months: number;
        online_enabled: boolean; online_slug: string | null; online_days_ahead: number; online_min_notice_hours: number;
        online_cancel_hours: number; online_auto_confirm: boolean; online_daily_limit: number;
        online_policy_text: string | null; online_privacy_url: string | null; online_contact_phone: string | null;
        online_accent: string | null; online_theme: "light" | "dark";
      }>;
      spa_rooms: Tbl<{
        id: string; organisation_id: string; location_id: string; name: string;
        kind: "treatment" | "nail_bar" | "thermal" | "other"; archived_at: string | null; created_by: string | null;
        created_at: string; updated_at: string; capacity: number;
      }>;
      spa_treatments: Tbl<{
        id: string; organisation_id: string; location_id: string; name: string; minutes: number;
        needs_consultation: boolean; external_code: string | null; archived_at: string | null;
        created_by: string | null; created_at: string; updated_at: string; price_pence: number;
        vat_rate_bp: number; category: string | null; description: string | null; turnover_minutes: number | null;
        room_kinds: ("treatment" | "nail_bar" | "thermal" | "other")[]; online: boolean; guests: number;
        needs_therapist: boolean;
      }>;
      spa_opening_hours: Tbl<{
        id: string; organisation_id: string; location_id: string; weekday: number; opens: string; closes: string;
      }>;
      spa_closures: Tbl<{
        id: string; organisation_id: string; location_id: string; on_date: string; reason: string | null;
      }>;
      spa_equipment: Tbl<{
        id: string; organisation_id: string; location_id: string; name: string; quantity: number;
        archived_at: string | null; created_at: string; updated_at: string;
      }>;
      spa_treatment_equipment: Tbl<{
        organisation_id: string; treatment_id: string; equipment_id: string; units: number;
      }>;
      spa_packages: Tbl<{
        id: string; organisation_id: string; location_id: string; name: string; description: string | null;
        inclusions: string | null; price_pence: number; vat_rate_bp: number; online: boolean;
        archived_at: string | null; created_at: string; updated_at: string;
      }>;
      spa_package_items: Tbl<{
        organisation_id: string; package_id: string; treatment_id: string; sort: number;
      }>;
      spa_therapist_treatments: Tbl<{
        organisation_id: string; membership_id: string; treatment_id: string; created_at: string;
      }>;
      spa_consent_form_versions: Tbl<{
        id: string; organisation_id: string; location_id: string; version: number; title: string; body: string;
        published_at: string; published_by: string | null;
      }>;
      spa_consult_form_versions: Tbl<{
        id: string; organisation_id: string; location_id: string; version: number; questions: Json;
        published_at: string; published_by: string | null;
      }>;
      spa_appointments: Tbl<{
        id: string; organisation_id: string; location_id: string; department_id: string | null;
        treatment_id: string | null; therapist_id: string | null; room_id: string | null; starts_at: string;
        ends_at: string; status: "booked" | "checked_in" | "completed" | "cancelled" | "no_show";
        guest_name: string | null; guest_stay_ref: string | null; source: "manual" | "integration";
        connection_id: string | null; clash: boolean; unmapped_code: string | null; created_by: string | null;
        created_at: string; updated_at: string; booking_id: string; guest_label: string | null;
        price_pence: number | null; vat_rate_bp: number | null;
      }>;
      ev_online_settings: Tbl<{
        location_id: string; organisation_id: string; enabled: boolean; slug: string | null; phone: string | null;
        privacy_url: string | null; intro: string | null; accent: string | null; theme: "light" | "dark";
        daily_limit: number; retention_months: number; updated_by: string | null; updated_at: string;
      }>;
      ev_online_sites: Tbl<{
        id: string; organisation_id: string; location_id: string; origin: string; created_by: string | null; created_at: string;
      }>;
      ev_enquiries: Tbl<{
        id: string; organisation_id: string; location_id: string; ref: string; status: string; event_type: string;
        wanted_on: string; date_flexible: boolean; start_time: string | null; guests: number; name: string; email: string;
        phone: string; company: string | null; message: string | null; event_id: string | null; answered_by: string | null;
        answered_at: string | null; created_at: string;
      }>;
      ev_sales_settings: Tbl<{
        location_id: string; organisation_id: string; seller_name: string; address: string; phone: string;
        email: string | null; vat_registered: boolean; show_ex_vat: boolean; privacy_url: string | null;
        updated_by: string | null; updated_at: string;
      }>;
      ev_price_items: Tbl<{
        id: string; organisation_id: string; location_id: string; name: string; note: string | null; section: string;
        per_person: boolean; price_pence: number; vat_bp: number | null; archived_at: string | null; created_at: string;
        updated_by: string | null;
      }>;
      ev_terms_versions: Tbl<{
        id: string; organisation_id: string; location_id: string; version: number; sections: Json;
        created_by: string | null; created_at: string;
      }>;
      ev_document_drafts: Tbl<{
        event_id: string; organisation_id: string; kind: string; content: Json; updated_by: string | null;
        updated_at: string;
      }>;
      ev_invoice_settings: Tbl<{
        location_id: string;
        organisation_id: string;
        legal_name: string;
        address: string;
        phone: string;
        email: string | null;
        company_number: string | null;
        vat_number: string | null;
        payment_days: number;
        payment_note: string | null;
        bank_name: string | null;
        sort_code: string | null;
        account_number: string | null;
        prefix: string;
        first_number: number;
        bank_changed_at: string | null;
        updated_by: string | null;
        updated_at: string;
      }>;
      ev_invoice_drafts: Tbl<{
        event_id: string;
        organisation_id: string;
        kind: string;
        content: Json;
        updated_by: string | null;
        updated_at: string;
      }>;
      ev_invoices: Tbl<{
        id: string;
        organisation_id: string;
        location_id: string;
        event_id: string;
        kind: string;
        seq: number;
        number: string;
        content: Json;
        total_pence: number;
        issued_on: string;
        due_on: string | null;
        credits_id: string | null;
        issued_by: string | null;
        issued_at: string;
      }>;
      ev_invoice_payments: Tbl<{
        id: string;
        organisation_id: string;
        invoice_id: string;
        refund: boolean;
        amount_pence: number;
        paid_on: string;
        method: string;
        reference: string | null;
        recorded_by: string | null;
        recorded_at: string;
        reversed_by: string | null;
        reversed_at: string | null;
        reversed_reason: string | null;
      }>;
      ev_documents: Tbl<{
        id: string; organisation_id: string; event_id: string; kind: string; version: number; content: Json;
        fingerprint: string; valid_until: string; starts_at: string; ends_at: string; location_id: string;
        space_id: string | null; issued_by: string | null; issued_at: string; withdrawn_by: string | null;
        withdrawn_at: string | null; accepted_at: string | null; accepted_on: string | null;
        accepted_name: string | null; accepted_how: string | null; accepted_by: string | null;
        sheet_copied_at: string | null; sheet_copied_by: string | null;
      }>;
      spa_online_sites: Tbl<{
        id: string; organisation_id: string; location_id: string; origin: string; created_by: string | null;
        created_at: string;
      }>;
      spa_bookings: Tbl<{
        id: string; organisation_id: string; location_id: string; department_id: string | null; ref: string;
        status: "requested" | "confirmed" | "checked_in" | "completed" | "cancelled" | "no_show";
        source: "desk" | "phone" | "online" | "import"; guest_name: string | null; guest_email: string | null;
        guest_phone: string | null; guest_stay_ref: string | null; party_size: number; package_id: string | null;
        notes: string | null; payment: "unpaid" | "desk" | "room_charge" | "voucher" | "mixed";
        total_pence: number; vat_pence: number; voucher_id: string | null; posted_to_room_at: string | null;
        cancel_token_hash: string | null; created_by: string | null; created_at: string; updated_at: string;
        balance_method: "unpaid" | "desk" | "room_charge" | null; confirmed_at: string | null;
        confirmed_by: string | null; guest_cancelled_at: string | null;
      }>;
      spa_blocks: Tbl<{
        id: string; organisation_id: string; location_id: string; department_id: string | null;
        room_id: string | null; therapist_id: string | null; starts_at: string; ends_at: string;
        reason: string | null; created_by: string | null; created_at: string;
      }>;
      spa_vouchers: Tbl<{
        id: string; organisation_id: string; location_id: string | null; department_id: string | null;
        code: string; kind: "value" | "treatment"; value_pence: number | null; treatment_id: string | null;
        purpose: "single" | "multi"; issued_at: string; expires_on: string; buyer_name: string | null;
        balance_pence: number; status: "active" | "void" | "used"; voided_reason: string | null;
        paid_pence: number | null; paid_on: string | null; paid_by: "cash" | "card" | "bank" | "room" | "other" | null;
        voided_on: string | null;
        issued_by: string | null; updated_at: string;
      }>;
      spa_voucher_redemptions: Tbl<{
        id: string; organisation_id: string; voucher_id: string; booking_id: string | null; amount_pence: number;
        reason: "redeem" | "cancel_reversal" | "manager_restore" | "expiry_override"; actor_id: string | null;
        created_at: string; appointment_id: string | null;
      }>;
      spa_waitlist: Tbl<{
        id: string; organisation_id: string; location_id: string; department_id: string | null; on_date: string;
        treatment_id: string | null; package_id: string | null; earliest: string | null; latest: string | null;
        guest_name: string; guest_email: string | null; guest_phone: string | null; notes: string | null;
        status: "open" | "offered" | "booked" | "closed"; created_by: string | null; created_at: string;
        updated_at: string;
      }>;
      spa_appointment_events: Tbl<{
        id: string; organisation_id: string; appointment_id: string; kind: string; from_value: string | null;
        to_value: string | null; actor_id: string | null; at: string;
      }>;
      spa_consents: Tbl<{
        id: string; organisation_id: string; appointment_id: string; form_version_id: string; given: boolean;
        recorded_by: string | null; recorded_at: string;
      }>;
      /** The business's supplier list, shared by Stock and Food safety (was st_suppliers). */
      suppliers: Tbl<{
        id: string; organisation_id: string; name: string; address: string | null; contact_name: string | null; phone: string | null;
        email: string | null; account_ref: string | null; order_days: string | null; notes: string | null;
        archived_at: string | null; created_by: string | null; created_at: string; updated_at: string;
      }>;
      /** unit_cost_pence is not readable by signed-in users: use st_item_costs. */
      st_items: Tbl<{
        id: string; organisation_id: string; location_id: string; name: string;
        category: "food" | "soft_drinks" | "alcohol" | "cleaning" | "packaging" | "other";
        unit: "each" | "kg" | "g" | "litre" | "ml" | "bottle" | "case" | "pack" | "box" | "portion";
        storage_area: string | null; supplier_id: string | null; supplier_code: string | null;
        par_level: number | null; reorder_level: number | null; on_hand: number; last_counted_at: string | null;
        archived_at: string | null; created_by: string | null; created_at: string; updated_at: string;
      }>;
      st_stocktakes: Tbl<{
        id: string; organisation_id: string; location_id: string; category: string | null;
        status: "in_progress" | "submitted" | "approved" | "cancelled"; client_id: string | null;
        started_by: string | null; started_at: string; submitted_by: string | null; submitted_at: string | null;
        note: string | null; items_counted: number | null; items_not_counted: number | null;
        approved_by: string | null; approved_at: string | null; approval_note: string | null;
        cancelled_by: string | null; cancelled_at: string | null;
      }>;
      st_stocktake_counts: Tbl<{
        id: string; client_id: string; organisation_id: string; stocktake_id: string; item_id: string;
        quantity: number; counted_by: string | null; counted_at: string; received_at: string;
      }>;
      /** unit_cost_pence is not readable by signed-in users. */
      st_movements: Tbl<{
        id: string; organisation_id: string; location_id: string; item_id: string;
        kind: "opening" | "delivery" | "waste" | "count" | "adjustment";
        quantity_change: number; quantity_after: number; reason: string | null; note: string | null;
        supplier_id: string | null; reference: string | null; stocktake_id: string | null; batch_id: string | null;
        client_id: string | null; recorded_by: string | null; occurred_at: string; recorded_at: string;
      }>;
      ev_spaces: Tbl<{
        id: string; organisation_id: string; location_id: string; name: string;
        capacity_seated: number | null; capacity_standing: number | null; notes: string | null;
        archived_at: string | null; created_by: string | null; created_at: string; updated_at: string;
      }>;
      ev_events: Tbl<{
        id: string; organisation_id: string; location_id: string; space_id: string | null; title: string;
        event_type: "wedding" | "private_dining" | "party" | "conference" | "meeting" | "funeral" | "christmas" | "other";
        status: "enquiry" | "provisional" | "confirmed" | "completed" | "cancelled";
        starts_at: string; ends_at: string; guests: number; final_guests: number | null;
        final_numbers_due: string | null; hold_until: string | null;
        layout: "banquet" | "cabaret" | "theatre" | "classroom" | "boardroom" | "u_shape" | "reception" | "other" | null;
        team_notes: string | null; coordinator_id: string | null; sheet_version: number;
        sheet_issued_at: string | null; sheet_changed_at: string | null; confirmed_at: string | null;
        completed_at: string | null; cancelled_at: string | null; cancelled_reason: string | null;
        created_by: string | null; created_at: string; updated_at: string;
      }>;
      /** Organiser details and money: events managers only. */
      ev_event_details: Tbl<{
        event_id: string; organisation_id: string; contact_name: string | null; company: string | null;
        phone: string | null; email: string | null; quoted_total_pence: number | null; deposit_pence: number | null;
        deposit_due_on: string | null; deposit_paid_on: string | null; sales_notes: string | null; updated_at: string;
      }>;
      /** Working function sheet: events managers only. */
      ev_sheet_lines: Tbl<{
        id: string; organisation_id: string; event_id: string; position: number;
        section: "timings" | "food" | "drinks" | "room" | "equipment" | "staffing" | "other";
        at_time: string | null; description: string; quantity: number | null; unit_price_pence: number | null;
        notes: string | null;
      }>;
      /** Working dietary needs: events managers and sheet writers (readers see the issued snapshot only). */
      ev_dietary: Tbl<{
        id: string; organisation_id: string; event_id: string; position: number; guest_label: string;
        guests: number; requirement: string; allergens: string[];
      }>;
      ev_sheet_versions: Tbl<{
        id: string; organisation_id: string; event_id: string; version: number; snapshot: Json;
        change_note: string | null; issued_by: string | null; issued_at: string;
      }>;
      ev_tasks: Tbl<{
        id: string; organisation_id: string; event_id: string; title: string; due_on: string;
        assignee_id: string | null; done_at: string | null; done_by: string | null; created_by: string | null;
        created_at: string;
      }>;
      ev_fields: Tbl<{
        id: string; organisation_id: string; name: string; position: number; archived_at: string | null;
        created_by: string | null; created_at: string; updated_at: string;
      }>;
      ev_event_field_values: Tbl<{
        organisation_id: string; event_id: string; field_id: string; value: string; updated_at: string;
      }>;
      /** Reusable sheet templates: events managers only. */
      ev_sheet_templates: Tbl<{
        id: string; organisation_id: string; name: string; event_type: string | null; field_values: Json;
        lines: Json; archived_at: string | null; created_by: string | null; created_at: string; updated_at: string;
      }>;
      /** Read-only readers of an event's issued sheet: a department or a named person (one of the two). */
      ev_sheet_readers: Tbl<{
        id: string; organisation_id: string; event_id: string; department_id: string | null; user_id: string | null;
        added_by: string | null; created_at: string;
      }>;
      /** Menu files attached to an event, one row per version; withdrawn versions are kept. */
      ev_menus: Tbl<{
        id: string; organisation_id: string; event_id: string; version: number; file_path: string;
        file_name: string; mime_type: string; size_bytes: number; uploaded_by: string | null;
        uploaded_at: string; withdrawn_at: string | null; withdrawn_by: string | null;
      }>;
      /** Hotel system connection per property (pms.manage). Holds no password. */
      pms_connections: Tbl<{
        id: string; organisation_id: string; location_id: string; provider: "rezlynx";
        mode: "practice" | "live"; site_id: string | null; interface_id: number | null;
        operator_code: string | null; endpoint_key: string | null; rooms_to_sell: number | null;
        enabled: boolean; last_synced_at: string | null; last_sync_requested_at: string | null;
        last_status: "ok" | "partial" | "error" | null; last_error_code: "auth" | "timeout" | "fault" | null;
        created_by: string | null; created_at: string; updated_at: string;
      }>;
      /** Integration connections (granted columns only: no Vault secret ids). */
      integration_connections: Tbl<{
        id: string; organisation_id: string; location_id: string | null; provider: string;
        kind: string; status: "disabled" | "configured" | "active" | "error"; config: Json;
        last_sync_requested_at: string | null; last_synced_at: string | null;
        last_error_code: "auth" | "timeout" | "rate_limited" | "fault" | "config" | "validation" | null;
        created_by: string | null; created_at: string; updated_at: string;
      }>;
      /** Daily room and guest counts per property (London days). Counts only, no guest data. */
      pms_daily_figures: Tbl<{
        organisation_id: string; location_id: string; day: string; arrivals_rooms: number;
        arrivals_guests: number; departures_rooms: number; departures_guests: number;
        departures_left_rooms: number; inhouse_rooms: number; inhouse_guests: number;
        occupancy_pct: number | null; source: "practice" | "rezlynx"; synced_at: string;
      }>;
      incident_reports: Tbl<{
        id: string; organisation_id: string; location_id: string; department_id: string | null;
        kind: string; severity: string; title: string; description: string | null;
        photo_path: string | null; status: string; reported_by: string | null; reported_at: string;
        assigned_to: string | null; resolution_notes: string | null; resolved_by: string | null;
        resolved_at: string | null; updated_at: string;
        food_category: "complaint" | "suspected_illness" | "pest" | "foreign_body" | "other" | null;
      }>;
      briefings: Tbl<{
        id: string; organisation_id: string; location_id: string | null; department_id: string | null;
        briefing_date: string; title: string; body: string; requires_ack: boolean; allow_replies: boolean;
        published_by: string | null; published_at: string; archived_at: string | null;
      }>;
      briefing_acknowledgements: Tbl<{
        briefing_id: string; organisation_id: string; user_id: string; acknowledged_at: string;
      }>;
      sop_categories: Tbl<{
        id: string; organisation_id: string; name: string; archived_at: string | null; created_at: string;
      }>;
      sop_documents: Tbl<{
        id: string; organisation_id: string; category_id: string | null; title: string;
        owner_id: string | null; review_due_on: string | null; current_version_id: string | null;
        archived_at: string | null; created_at: string; updated_at: string;
        starter_key: string | null;
      }>;
      sop_versions: Tbl<{
        id: string; organisation_id: string; document_id: string; version_no: number; status: string;
        body: string; change_summary: string | null; requires_acknowledgement: boolean;
        target_role_ids: string[]; target_location_ids: string[]; created_by: string | null;
        created_at: string; updated_at: string; submitted_by: string | null; submitted_at: string | null;
        decided_by: string | null; decided_at: string | null; decision_comment: string | null;
        published_at: string | null; draft_title: string | null; draft_category_id: string | null;
      }>;
      sop_acknowledgements: Tbl<{
        id: string; organisation_id: string; version_id: string; user_id: string; acknowledged_at: string;
      }>;
      access_grants: Tbl<{ email: string; note: string | null; granted_by: string | null; granted_at: string }>;
      access_requests: Tbl<{
        id: string; business_name: string; contact_name: string; email: string; phone: string | null;
        message: string | null; status: "new" | "granted" | "declined"; handled_by: string | null;
        handled_at: string | null; created_at: string;
      }>;
      staff_profiles: Tbl<{
        membership_id: string; organisation_id: string; job_title: string | null; employment_type: string | null;
        start_date: string | null; phone: string | null; notes: string | null; updated_at: string;
        apprenticeship_start: string | null;
      }>;
      onboarding_steps: Tbl<{
        id: string; organisation_id: string; title: string; position: number; archived_at: string | null; created_at: string;
      }>;
      onboarding_progress: Tbl<{
        id: string; organisation_id: string; membership_id: string; step_id: string; completed_by: string | null; completed_at: string;
      }>;
      certificates: Tbl<{
        id: string; organisation_id: string; membership_id: string; name: string; issuer: string | null;
        issued_on: string | null; expires_on: string | null; source: "manual" | "training"; source_id: string | null;
        created_by: string | null; created_at: string; qualification_type_id: string | null;
        expiry_event_sent_on: string | null;
      }>;
      qualification_types: Tbl<{
        id: string; organisation_id: string; name: string; description: string | null; archived_at: string | null;
        created_by: string | null; created_at: string; updated_at: string;
      }>;
      qualification_requirements: Tbl<{
        id: string; organisation_id: string; qualification_type_id: string; role_id: string | null;
        department_id: string | null; created_by: string | null; created_at: string;
      }>;
      assigned_qualifications: Tbl<{
        id: string; organisation_id: string; membership_id: string; name: string; provider: string | null;
        due_on: string | null; notes: string | null; qualification_type_id: string | null;
        certificate_id: string | null; created_by: string | null; created_at: string; updated_at: string;
      }>;
      skills: Tbl<{ id: string; organisation_id: string; name: string; archived_at: string | null; created_at: string }>;
      staff_skills: Tbl<{
        id: string; organisation_id: string; membership_id: string; skill_id: string;
        level: "learning" | "competent" | "trainer"; signed_off_by: string | null; signed_off_at: string;
      }>;
      allergens: Tbl<{ key: string; sort_order: number; kinds: string[] }>;
      allergen_suppliers: Tbl<{
        id: string; organisation_id: string; name: string; contact: string | null; notes: string | null;
        archived_at: string | null; created_at: string; updated_at: string;
      }>;
      allergen_ingredients: Tbl<{
        id: string; organisation_id: string; name: string; supplier_id: string | null;
        product_code: string | null; ingredients_text: string | null;
        source: "spec_sheet" | "label" | "supplier" | "other" | null; spec_path: string | null;
        checked_by: string | null; checked_at: string | null; archived_at: string | null;
        created_by: string | null; created_at: string; updated_at: string;
      }>;
      allergen_ingredient_allergens: Tbl<{
        organisation_id: string; ingredient_id: string; allergen_key: string;
        status: "not_checked" | "contains" | "may_contain" | "not_present"; kinds: string[]; note: string | null;
      }>;
      allergen_recipes: Tbl<{
        id: string; organisation_id: string; name: string; is_sub_recipe: boolean; category: string | null;
        description: string | null; approved_version_id: string | null;
        review_reason: "ingredient_allergens" | "ingredient_details" | "recipe_items" | "cross_contact" | "recipe_details" | null;
        review_subject: string | null; review_since: string | null; archived_at: string | null;
        created_by: string | null; created_at: string; updated_at: string;
      }>;
      allergen_recipe_items: Tbl<{
        id: string; organisation_id: string; recipe_id: string; ingredient_id: string | null;
        sub_recipe_id: string | null; component: string | null; sort_order: number; created_at: string;
      }>;
      allergen_recipe_cross_contact: Tbl<{
        organisation_id: string; recipe_id: string; allergen_key: string; kinds: string[]; note: string;
        created_by: string | null; created_at: string;
      }>;
      allergen_dish_versions: Tbl<{
        id: string; organisation_id: string; recipe_id: string; version_no: number; name: string;
        category: string | null; description: string | null; allergens: Json; components: Json;
        change_note: string | null; approved_by: string | null; approved_by_name: string; approved_at: string;
      }>;
      allergen_menus: Tbl<{
        id: string; organisation_id: string; name: string; archived_at: string | null;
        created_by: string | null; created_at: string; updated_at: string;
      }>;
      allergen_menu_dishes: Tbl<{ organisation_id: string; menu_id: string; recipe_id: string }>;
      allergen_acknowledgements: Tbl<{
        id: string; organisation_id: string; version_id: string; user_id: string; acknowledged_at: string;
      }>;
      fs_equipment: Tbl<{
        id: string; organisation_id: string; location_id: string; name: string;
        kind: "fridge" | "freezer" | "hot_hold" | "display" | "other"; department_id: string | null;
        min_c: number | null; max_c: number | null; archived_at: string | null;
        created_by: string | null; created_at: string; updated_at: string;
      }>;
      fs_temperature_logs: Tbl<{
        id: string; organisation_id: string; location_id: string; equipment_id: string;
        reading_c: number; min_c: number | null; max_c: number | null; in_range: boolean;
        note: string | null; action_taken: string | null; corrective_action_id: string | null;
        recorded_by: string | null; recorded_at: string; client_id: string | null; photo_path: string | null;
      }>;
      fs_deliveries: Tbl<{
        id: string; organisation_id: string; location_id: string; supplier_name: string;
        items: string | null; invoice_ref: string | null; chilled_temp_c: number | null;
        frozen_temp_c: number | null; packaging_ok: boolean; dates_ok: boolean;
        outcome: "accepted" | "accepted_with_issue" | "rejected"; issue: string | null;
        corrective_action_id: string | null; recorded_by: string | null; recorded_at: string;
        client_id: string | null; photo_path: string | null;
        supplier_id: string | null; supplier_status_at_delivery: SupplierStatus | null;
        unapproved_reason: string | null;
      }>;
      /** Append-only approval history; written only by fs_set_supplier_status. */
      fs_supplier_statuses: Tbl<{
        id: string; organisation_id: string; supplier_id: string; status: SupplierStatus;
        condition_text: string | null; reason: string | null; la_registered: boolean | null;
        hygiene_rating: string | null; rating_checked_on: string | null; certification: string | null;
        certification_expires_on: string | null; has_food_safety_system: boolean | null;
        products: string | null; notes: string | null; review_due_on: string | null;
        set_by: string | null; set_at: string;
      }>;
      fs_supplier_documents: Tbl<{
        id: string; organisation_id: string; supplier_id: string;
        doc_type: "certificate" | "insurance" | "specification" | "other"; title: string; path: string;
        expires_on: string | null; expiry_event_sent_on: string | null; uploaded_by: string | null;
        uploaded_at: string;
      }>;
      fs_haccp_plans: Tbl<{
        id: string; organisation_id: string; location_id: string;
        nation: "england" | "wales" | "northern_ireland" | "scotland"; created_by: string | null;
        created_at: string;
      }>;
      fs_haccp_versions: Tbl<{
        id: string; organisation_id: string; location_id: string; plan_id: string; version_no: number;
        status: "draft" | "published" | "superseded"; scope: string; team_member_ids: string[];
        guide: "sfbb" | "cooksafe" | "safe_catering" | "none"; prerequisites: Json;
        review_due_on: string | null; published_by: string | null; published_at: string | null;
        created_by: string | null; created_at: string; saved_at: string;
      }>;
      fs_haccp_steps: Tbl<{
        id: string; organisation_id: string; location_id: string; version_id: string; position: number;
        name: string; description: string;
      }>;
      fs_haccp_hazards: Tbl<{
        id: string; organisation_id: string; location_id: string; version_id: string; step_id: string;
        position: number; hazard_type: "microbiological" | "chemical" | "physical" | "allergen";
        description: string; control_measure: string;
      }>;
      fs_haccp_ccps: Tbl<{
        id: string; organisation_id: string; location_id: string; version_id: string; step_id: string;
        critical_limit: string; limit_value: number | null;
        limit_unit: "°C" | "minutes" | "hours" | "pH" | "other" | null; monitoring: string;
        frequency: string; responsible: string; corrective_action: string; verification: string;
      }>;
      fs_haccp_ccp_links: Tbl<{
        id: string; organisation_id: string; location_id: string; version_id: string; ccp_id: string;
        link_type: "equipment" | "cleaning_task" | "deliveries"; equipment_id: string | null;
        cleaning_task_id: string | null;
      }>;
      fnb_prep_items: Tbl<{
        id: string; organisation_id: string; location_id: string; name: string; section: string | null;
        unit: string; par_quantity: number | null; department_id: string | null; recipe_id: string | null;
        stock_item_id: string | null; sort: number; archived_at: string | null; created_by: string | null;
        created_at: string;
      }>;
      fnb_prep_lists: Tbl<{
        id: string; organisation_id: string; location_id: string; service_date: string;
        period: "all_day" | "morning" | "evening"; status: "open" | "closed"; created_by: string | null;
        created_at: string; closed_by: string | null; closed_at: string | null;
      }>;
      fnb_prep_tasks: Tbl<{
        id: string; organisation_id: string; location_id: string; list_id: string; item_id: string | null;
        name: string; quantity: number | null; unit: string; department_id: string | null;
        assigned_to: string | null; status: "to_do" | "doing" | "done" | "not_needed";
        done_by: string | null; done_at: string | null; note: string | null; sort: number; created_at: string;
      }>;
      fnb_eighty_six: Tbl<{
        id: string; organisation_id: string; location_id: string; name: string; area: "kitchen" | "bar";
        reason: "ran_out" | "quality" | "supplier" | "equipment" | "other"; note: string | null;
        recipe_id: string | null; stock_item_id: string | null; marked_by: string | null; marked_at: string;
        back_by: string | null; back_at: string | null; expires_at: string;
      }>;
      fnb_refusals: Tbl<{
        id: string; organisation_id: string; location_id: string; occurred_at: string;
        area: "bar" | "restaurant" | "other"; product: "alcohol" | "other_age_restricted";
        reason: "no_id" | "id_not_accepted" | "appeared_underage" | "intoxicated" | "proxy_purchase" | "behaviour" | "other";
        id_type_seen: "passport" | "driving_licence" | "pass_card" | "other" | null; description: string | null;
        recorded_by: string | null; recorded_at: string; witness_id: string | null; reviewed_by: string | null;
        reviewed_at: string | null;
      }>;
      fnb_refusal_notes: Tbl<{
        id: string; organisation_id: string; location_id: string; refusal_id: string; body: string;
        created_by: string | null; created_at: string;
      }>;
      reg_analyses: Tbl<{
        id: string; version_id: string; method: string; ai_run_id: string | null; fields: Json;
        created_at: string;
      }>;
      reg_assessment_events: Tbl<{
        id: string; organisation_id: string; assessment_id: string; status: string;
        area_keys: string[]; department_kinds: string[]; notes: string | null; actor: string | null;
        created_at: string;
      }>;
      reg_assessments: Tbl<{
        id: string; organisation_id: string; item_id: string; location_id: string | null;
        status: string; area_keys: string[]; department_kinds: string[]; notes: string | null;
        decided_by: string | null; decided_at: string; created_at: string; updated_at: string;
      }>;
      reg_control_links: Tbl<{
        id: string; organisation_id: string; obligation_id: string | null;
        condition_id: string | null; kind: string; ref_id: string; created_by: string | null;
        created_at: string;
      }>;
      reg_events: Tbl<{
        id: string; item_id: string | null; version_id: string | null; source_id: string | null;
        kind: string; actor: string | null; detail: Json; created_at: string;
      }>;
      reg_item_versions: Tbl<{
        id: string; item_id: string; version_no: number; retrieved_at: string; content_hash: string;
        source_updated_at: string | null; change_kind: string; changes: Json | null;
        created_at: string;
      }>;
      reg_items: Tbl<{
        id: string; canonical_url: string; title: string; authority: string | null;
        doc_type: string | null; jurisdictions: string[]; categories: string[]; area_keys: string[];
        department_kinds: string[]; published_at: string | null; effective_from: string | null;
        first_seen_at: string; current_version_id: string | null; status: string;
        supersedes: string | null; superseded_by: string | null; withdrawn_at: string | null;
        in_library: boolean; library_added_by: string | null; library_added_at: string | null;
        legislation_uri: string | null; changes_not_applied: boolean; simulated: boolean;
        created_at: string; updated_at: string;
      }>;
      reg_library_candidates: Tbl<{
        id: string; title: string; official_url: string; authority: string; doc_type: string;
        category: string; nations: string[]; relevance: string; evidence: string;
        decision: string | null; decision_note: string | null; decided_by: string | null;
        decided_at: string | null; item_id: string | null; created_at: string;
      }>;
      reg_licence_conditions: Tbl<{
        id: string; organisation_id: string; licence_id: string; number: string | null;
        text: string; obligation_id: string | null; created_by: string | null; created_at: string;
        updated_at: string;
      }>;
      reg_licence_events: Tbl<{
        id: string; organisation_id: string; licence_id: string; kind: string; snapshot: Json;
        actor: string | null; created_at: string;
      }>;
      reg_licences: Tbl<{
        id: string; organisation_id: string; location_id: string | null; type: string;
        reference: string | null; issuing_authority: string | null;
        holder_membership_id: string | null; holder_name: string | null; granted_on: string | null;
        expires_on: string | null; next_date_on: string | null; next_date_kind: string | null;
        status: string; item_ids: string[]; file_path: string | null; notes: string | null;
        created_by: string | null; created_at: string; updated_at: string;
      }>;
      reg_monitor_runs: Tbl<{
        id: string; source_id: string; started_at: string; finished_at: string | null;
        outcome: string; entries_read: number; new_items: number; new_versions: number;
        error: string | null;
      }>;
      reg_notification_prefs: Tbl<{
        id: string; organisation_id: string; user_id: string; categories: string[]; digest: boolean;
        effective_reminders: boolean; last_seen_at: string | null; updated_at: string;
      }>;
      reg_obligation_events: Tbl<{
        id: string; organisation_id: string; obligation_id: string; snapshot: Json;
        actor: string | null; created_at: string;
      }>;
      reg_obligations: Tbl<{
        id: string; organisation_id: string; item_id: string; requirement: string;
        jurisdictions: string[]; business_types: string[]; area_keys: string[];
        department_kinds: string[]; responsible_role: string | null; effective_from: string | null;
        evidence_expected: string | null; review_frequency: string; status: string;
        review_due: string | null; created_by: string | null; created_at: string;
        updated_at: string;
      }>;
      reg_sightings: Tbl<{
        id: string; item_id: string; source_id: string; entry_url: string; seen_at: string;
      }>;
      reg_sources: Tbl<{
        id: string; key: string; authority: string; name: string; homepage_url: string;
        feed_url: string; method: string; jurisdictions: string[]; categories: string[];
        enabled: boolean; check_interval: string; next_check_at: string | null;
        last_success_at: string | null; last_item_at: string | null; status: string;
        last_error: string | null; consecutive_failures: number; terms_note: string | null;
        verified_by: string | null; verified_at: string | null; simulated: boolean;
        created_at: string; updated_at: string;
      }>;
      reg_verifications: Tbl<{
        id: string; version_id: string; verifier: string; decision: string; facts: Json;
        notes: string | null; created_at: string;
      }>;
      reg_version_sections: Tbl<{
        id: string; version_id: string; ord: number; anchor: string; heading: string | null;
        body: string; created_at: string;
      }>;
      fs_haccp_changes: Tbl<{
        id: string; organisation_id: string; location_id: string; plan_id: string;
        change_kind: "dish" | "supplier" | "equipment" | "process" | "other"; note: string;
        recorded_by: string | null; recorded_at: string;
      }>;
      fs_cleaning_tasks: Tbl<{
        id: string; organisation_id: string; location_id: string; title: string; area: string | null;
        frequency: "daily" | "weekly" | "monthly"; method: string | null; chemicals: string | null;
        sop_document_id: string | null; starts_on: string; archived_at: string | null;
        created_by: string | null; created_at: string; updated_at: string;
      }>;
      fs_cleaning_signoffs: Tbl<{
        id: string; organisation_id: string; location_id: string; task_id: string; period_start: string;
        late: boolean; note: string | null; signed_by: string | null; signed_at: string;
        client_id: string | null; photo_path: string | null;
      }>;
      checklist_verifications: Tbl<{
        id: string; organisation_id: string; location_id: string | null; run_id: string; note: string | null;
        verified_by: string | null; verified_at: string;
      }>;
      action_settings: Tbl<{
        organisation_id: string; raise_after_hours: number; alert_after_hours: number; alerts_on: boolean;
        updated_by: string | null; updated_at: string;
      }>;
      action_item_states: Tbl<{
        organisation_id: string; kind: string; ref_id: string; title: string | null; owner_id: string | null;
        snoozed_until: string | null; snooze_note: string | null; updated_by: string | null; updated_at: string;
        location_id: string | null;
      }>;
      ai_settings: Tbl<{
        organisation_id: string; mode: "practice" | "live"; automation_level: "suggest" | "draft" | "routine";
        monthly_limit: number; updated_by: string | null; updated_at: string;
        core_paused: boolean; monthly_budget_pence: number;
      }>;
      ai_requests: Tbl<{
        id: string; organisation_id: string; user_id: string | null; location_id: string | null;
        kind: "sop" | "copilot"; mode: "practice" | "live"; question: string;
        outcome: "pending" | "answered" | "no_source" | "safety" | "declined" | "error";
        model: string | null; input_tokens: number | null; output_tokens: number | null; sources: Json;
        tasks_created: number; created_at: string; finished_at: string | null;
      }>;
      ai_runs: Tbl<{
        id: string; organisation_id: string; user_id: string | null; location_id: string | null;
        request_id: string | null; kind: "copilot" | "briefing"; mode: "practice" | "live";
        authority_level: number; question: string | null; status: "running" | "closed";
        outcome: "answered" | "partial" | "safety" | "refused" | "error" | null;
        provider: "practice" | "mock" | "anthropic" | null; model: string | null;
        input_tokens: number; output_tokens: number; cost_millipence: number; tool_calls: number;
        fallback: boolean; guard_removed: number; answer: Json; started_at: string; finished_at: string | null;
      }>;
      ai_tool_calls: Tbl<{
        id: string; organisation_id: string; run_id: string; user_id: string | null; seq: number;
        tool: string; status: "ok" | "not_permitted" | "invalid_input" | "error"; reason: string | null;
        sensitivity: "operational" | "personal" | null; access: "read" | "write" | null;
        input: Json; sources: Json; duration_ms: number; created_at: string;
      }>;
      ai_proposals: Tbl<{
        id: string; organisation_id: string; run_id: string; user_id: string | null; action_type: string;
        authority_level: number; payload: Json; preview: string;
        status: "proposed" | "approved" | "rejected" | "expired" | "executed" | "failed";
        decided_by: string | null; decided_at: string | null; undo: Json | null; created_at: string;
      }>;
      business_events: Tbl<{
        id: string; organisation_id: string; location_id: string | null; department_id: string | null;
        occurred_at: string; recorded_at: string; kind: string; entity_type: string; entity_id: string | null;
        actor_membership_id: string | null; subject_membership_id: string | null;
        sensitivity: "operational" | "personal" | "restricted"; payload: Json;
      }>;
      metrics_daily: Tbl<{
        organisation_id: string; location_id: string; day: string; metric: string; value: number;
        computed_at: string;
      }>;      // ---- Workspace foundation (stream W, 10/12/2026) ----
      job_positions: Tbl<{
        id: string; organisation_id: string; name: string;
        department_kind: string | null; workspace_template_key: string | null;
        archived_at: string | null; created_at: string; updated_at: string;
      }>;
      member_notification_settings: Tbl<{
        membership_id: string; organisation_id: string; shift_reminders: boolean; updated_at: string;
        push_off: string[]; quiet_from: string | null; quiet_to: string | null;
      }>;
      member_preferences: Tbl<{
        membership_id: string; organisation_id: string; surface: string; schema_version: number;
        doc: Json; created_at: string; updated_at: string;
      }>;
      workspace_templates: Tbl<{
        id: string; organisation_id: string;
        scope: "organisation" | "role" | "department_kind" | "job_position";
        scope_key: string; surface: string; doc: Json; mandatory_keys: string[];
        created_at: string; updated_at: string;
      }>;
    };
    Views: {
      /** Each supplier's latest approval status and document expiry counts (security invoker). */
      fs_supplier_current: {
        Row: {
          supplier_id: string; organisation_id: string; name: string; archived_at: string | null;
          status: SupplierStatus; condition_text: string | null; reason: string | null;
          review_due_on: string | null; set_at: string | null; docs_expired: number;
          docs_expiring_30: number;
        };
        Relationships: [];
      };
    };
    Functions: {
      ns_set_buddy: {
        Args: { p_org: string; p_membership: string; p_buddy: string | null };
        Returns: undefined;
      };
      mlaw_save_site: {
        Args: {
          p_org: string;
          p_location: string;
          p_capacity: number;
          p_note: string | null;
          p_drill_months: number;
        };
        Returns: undefined;
      };
      mlaw_link_pack: {
        Args: { p_org: string; p_location: string; p_sop_ids: string[]; p_template_ids: string[] };
        Returns: undefined;
      };
      mlaw_record_notice: {
        Args: {
          p_org: string;
          p_location: string;
          p_notified_on: string;
          p_reason: string;
          p_note: string | null;
        };
        Returns: string;
      };
      mlaw_readiness: {
        Args: { p_org: string };
        Returns: {
          location_id: string;
          location_name: string;
          expected_capacity: number | null;
          capacity_note: string | null;
          drill_every_months: number;
          pack_created_at: string | null;
          procedure: number | null;
          sop_id: string | null;
          sop_published: boolean | null;
          aware: number | null;
          staff: number | null;
          template_id: string | null;
          last_drill_on: string | null;
          last_notice_on: string | null;
          last_notice_reason: string | null;
        }[];
      };
      rc_save_costing: {
        Args: {
          p_org: string;
          p_recipe: string;
          p_yield: number;
          p_target: number;
          p_lines: Json;
        };
        Returns: undefined;
      };
      rc_save_price: {
        Args: {
          p_org: string;
          p_recipe: string;
          p_location: string;
          p_price_pence: number | null;
          p_vat: number;
        };
        Returns: undefined;
      };
      rc_costing: {
        Args: { p_org: string; p_location: string };
        Returns: {
          recipe_id: string;
          name: string;
          category: string | null;
          is_sub_recipe: boolean;
          cost_pence: number | null;
          complete: boolean;
          unmatched: number;
          price_pence: number | null;
          vat_rate: number | null;
          gp_pct: number | null;
          food_cost_pct: number | null;
          target_gp_pct: number;
          below_target: boolean;
          cost_moved_pct: number | null;
        }[];
      };
      rc_dish_lines: {
        Args: { p_org: string; p_recipe: string; p_location: string };
        Returns: {
          line_id: string;
          st_item_id: string | null;
          sub_recipe_id: string | null;
          label: string;
          quantity: number;
          unit: string;
          note: string | null;
          item_unit: string | null;
          unit_cost_pence: number | null;
          line_cost_pence: number | null;
          matched: boolean;
          sort_order: number;
        }[];
      };
      ns_record_checkin: {
        Args: {
          p_org: string;
          p_membership: string;
          p_day: number;
          p_rating: string;
          p_note: string | null;
        };
        Returns: string;
      };
      ns_new_starters: {
        Args: { p_org: string };
        Returns: {
          membership_id: string;
          starts_on: string;
          buddy_membership_id: string | null;
          done_days: number[];
        }[];
      };
      ns_signs: {
        Args: { p_org: string };
        Returns: { membership_id: string; sign: string; n: number }[];
      };
      ns_early_leavers: {
        Args: { p_org: string; p_months?: number };
        Returns: { location_id: string; leavers: number; starters: number }[];
      };
      ns_keep_months: {
        Args: { p_org: string };
        Returns: number;
      };
      ns_set_keep_months: {
        Args: { p_org: string; p_months: number; p_seen: number };
        Returns: undefined;
      };
      ns_my_plan: {
        Args: { p_org: string };
        Returns: {
          starts_on: string;
          buddy_name: string | null;
          day: number;
          due_on: string;
          done: boolean;
        }[];
      };
      fnb_prep_item_save: {
        Args: {
          p_org: string; p_id: string | null; p_location: string; p_name: string; p_section: string | null;
          p_unit: string; p_par: number | null; p_department: string | null; p_recipe: string | null;
          p_stock_item: string | null; p_sort: number;
        };
        Returns: string;
      };
      fnb_prep_item_archive: { Args: { p_org: string; p_id: string; p_archive: boolean }; Returns: undefined };
      fnb_build_prep_list: {
        Args: { p_org: string; p_location: string; p_date: string; p_period: string };
        Returns: string;
      };
      fnb_prep_task_save: {
        Args: {
          p_org: string; p_id: string | null; p_list: string | null; p_name: string; p_quantity: number | null;
          p_unit: string; p_assigned_to: string | null; p_department: string | null;
        };
        Returns: string;
      };
      fnb_prep_task_set_status: {
        Args: { p_org: string; p_id: string; p_status: string; p_note: string | null };
        Returns: undefined;
      };
      fnb_prep_list_close: { Args: { p_org: string; p_id: string }; Returns: undefined };
      fnb_eighty_six_mark: {
        Args: {
          p_org: string; p_location: string; p_name: string; p_area: string; p_reason: string;
          p_note: string | null; p_recipe: string | null; p_stock_item: string | null;
        };
        Returns: string;
      };
      fnb_eighty_six_back: { Args: { p_org: string; p_id: string }; Returns: undefined };
      fnb_record_refusal: {
        Args: {
          p_org: string; p_location: string; p_occurred_at: string; p_area: string; p_product: string;
          p_reason: string; p_id_type: string | null; p_description: string | null; p_witness: string | null;
        };
        Returns: string;
      };
      fnb_review_refusal: { Args: { p_org: string; p_id: string }; Returns: undefined };
      fnb_add_refusal_note: { Args: { p_org: string; p_id: string; p_body: string }; Returns: string };
      reg_admin_ai_status: { Args: Record<PropertyKey, never>; Returns: Json };
      reg_admin_analysis_queue: { Args: { p_limit?: number; p_method?: string }; Returns: Json };
      reg_admin_candidate_add: { Args: { p_candidate: Json }; Returns: string };
      reg_admin_candidate_decide: {
        Args: { p_candidate: string; p_decision: string; p_note: string | null };
        Returns: string;
      };
      reg_admin_item_facts: { Args: { p_item: string; p_facts: Json }; Returns: undefined };
      reg_admin_record_analysis: {
        Args: { p_version: string; p_method: string; p_fields: Json; p_run: Json; p_proof?: string | null };
        Returns: string;
      };
      reg_admin_record_analysis_failure: {
        Args: { p_version: string; p_method: string; p_run: Json };
        Returns: undefined;
      };
      reg_admin_source_enable: { Args: { p_source: string; p_on: boolean }; Returns: undefined };
      reg_admin_source_save: { Args: { p_source: Json }; Returns: string };
      reg_admin_queue: {
        Args: Record<string, never>;
        Returns: {
          version_id: string; item_id: string; title: string; authority: string; version_no: number;
          change_kind: string; retrieved_at: string; item_status: string; needs_more: boolean;
        }[];
      };
      reg_admin_test_source: { Args: { p_source: string }; Returns: string };
      reg_admin_sources: {
        Args: Record<string, never>;
        Returns: {
          id: string; key: string; authority: string; name: string; method: string; enabled: boolean;
          status: string; last_success_at: string | null; last_item_at: string | null;
          next_check_at: string | null; consecutive_failures: number; last_error: string | null;
          simulated: boolean;
        }[];
      };
      reg_admin_verify: {
        Args: { p_version: string; p_decision: string; p_facts: Json; p_notes: string | null };
        Returns: undefined;
      };
      reg_assess: {
        Args: {
          p_org: string; p_item: string; p_location: string | null; p_status: string;
          p_areas: string[]; p_kinds: string[]; p_notes: string | null;
        };
        Returns: string;
      };
      reg_awaiting_assessment: {
        Args: { p_org: string };
        Returns: { item_id: string; title: string; category: string; verified_at: string }[];
      };
      reg_badge_count: { Args: { p_org: string }; Returns: number };
      reg_condition_link: {
        Args: { p_org: string; p_condition: string; p_kind: string; p_ref: string; p_on: boolean };
        Returns: undefined;
      };
      reg_control_link: {
        Args: { p_org: string; p_obligation: string; p_kind: string; p_ref: string; p_on: boolean };
        Returns: undefined;
      };
      reg_dashboard: {
        Args: Record<string, never>;
        Returns: {
          category: string; item_id: string; title: string; authority: string | null;
          doc_type: string | null; status: string; published_at: string | null; first_seen_at: string;
          latest_version_at: string; version_count: number; canonical_url: string;
          jurisdictions: string[];
        }[];
      };
      reg_library_counts: {
        Args: Record<string, never>;
        Returns: { category: string; documents: number }[];
      };
      reg_licence_condition_delete: { Args: { p_org: string; p_condition: string }; Returns: undefined };
      reg_licence_condition_save: { Args: { p_org: string; p_condition: Json }; Returns: string };
      reg_licence_file_set: {
        Args: { p_org: string; p_licence: string; p_path: string | null };
        Returns: undefined;
      };
      reg_licence_save: { Args: { p_org: string; p_licence: Json }; Returns: string };
      reg_obligation_save: { Args: { p_org: string; p_obligation: Json }; Returns: string };
      reg_prefs_save: { Args: { p_org: string; p_prefs: Json }; Returns: undefined };
      pms_save_connection: {
        Args: {
          p_location: string; p_mode: string; p_site_id: string | null; p_interface_id: number | null;
          p_operator_code: string | null; p_password: string | null; p_endpoint_key: string | null;
          p_rooms_to_sell: number | null;
        };
        Returns: string;
      };
      pms_set_rooms: {
        Args: { p_location: string; p_rooms: number | null };
        Returns: undefined;
      };
      pms_set_rooms_from: {
        Args: { p_location: string; p_rooms: number | null; p_from: string };
        Returns: undefined;
      };
      pms_remove_rooms_from: {
        Args: { p_location: string; p_from: string };
        Returns: undefined;
      };
      pms_rooms_dates: {
        Args: { p_location: string };
        Returns: { from_day: string; rooms: number | null }[];
      };
      pms_disconnect: {
        Args: { p_location: string };
        Returns: undefined;
      };
      pms_request_sync: {
        Args: { p_location: string };
        Returns: undefined;
      };
      integration_save_connection: {
        Args: { p_org: string; p_location: string | null; p_provider: string; p_config: Json };
        Returns: string;
      };
      integration_set_status: {
        Args: { p_connection: string; p_status: string };
        Returns: undefined;
      };
      integration_set_credential: {
        Args: { p_connection: string; p_secret: string };
        Returns: undefined;
      };
      integration_rotate_webhook_secret: {
        Args: { p_connection: string };
        Returns: string;
      };
      integration_delete_connection: {
        Args: { p_connection: string };
        Returns: undefined;
      };
      integration_request_sync: {
        Args: { p_connection: string };
        Returns: string;
      };
      integration_webhook_intake: {
        Args: {
          p_provider: string; p_connection: string; p_delivery_id: string; p_timestamp: number;
          p_signature: string; p_event_type: string | null; p_body: string;
        };
        Returns: string;
      };
      integration_overview: {
        Args: { p_org: string };
        Returns: {
          provider: string; kind: string; is_mock: boolean; supports_webhooks: boolean;
          provider_enabled: boolean; platform_on: boolean; mocks_allowed: boolean;
        }[];
      };
      integration_connection_secrets: {
        Args: { p_org: string };
        Returns: { connection_id: string; has_credential: boolean; has_signing_secret: boolean }[];
      };
      ai_save_settings: {
        Args: { p_organisation_id: string; p_mode: string; p_automation_level: string; p_monthly_limit: number };
        Returns: undefined;
      };
      ai_begin_request: {
        Args: { p_organisation_id: string; p_kind: string; p_location_id: string | null; p_question: string; p_mode: string };
        Returns: string;
      };
      ai_finish_request: {
        Args: {
          p_organisation_id: string; p_request_id: string; p_outcome: string; p_model: string | null;
          p_input_tokens: number; p_output_tokens: number; p_sources: Json; p_tasks_created: number;
        };
        Returns: undefined;
      };
      ai_usage: {
        Args: { p_organisation_id: string };
        Returns: { live_used: number; practice_used: number; monthly_limit: number }[];
      };
      ai_set_core_controls: {
        Args: { p_organisation_id: string; p_paused: boolean; p_monthly_budget_pence: number };
        Returns: undefined;
      };
      ai_live_proof_ok: {
        Args: { p_organisation_id: string; p_server_proof: string | null };
        Returns: boolean;
      };
      ai_run_begin: {
        Args: {
          p_organisation_id: string; p_kind: string; p_location_id: string | null; p_question: string | null;
          p_mode: string; p_authority_level: number; p_request_id: string | null;
          p_server_proof?: string | null;
        };
        Returns: { run_id: string; run_key: string }[];
      };
      ai_run_tool_call: {
        Args: {
          p_organisation_id: string; p_run_id: string; p_run_key: string; p_seq: number; p_tool: string;
          p_status: string; p_reason: string | null; p_input: Json; p_sources: Json; p_duration_ms: number;
        };
        Returns: undefined;
      };
      ai_run_finish: {
        Args: {
          p_organisation_id: string; p_run_id: string; p_run_key: string; p_outcome: string;
          p_provider: string; p_model: string | null; p_input_tokens: number; p_output_tokens: number;
          p_cost_millipence: number; p_fallback: boolean; p_guard_removed: number; p_answer: Json;
        };
        Returns: undefined;
      };
      ai_core_status: {
        Args: { p_organisation_id: string };
        Returns: {
          paused: boolean; live_mode: boolean; budget_left: boolean;
          monthly_budget_pence: number | null; used_millipence: number | null;
        }[];
      };
      assistant_search_sops: {
        Args: { p_organisation_id: string; p_query: string; p_limit?: number };
        Returns: { document_id: string; version_id: string; title: string; body: string; rank: number }[];
      };
      allergen_suggestion: {
        Args: { p_recipe: string };
        Returns: {
          allergen_key: string; status: "not_checked" | "contains" | "may_contain" | "not_present";
          kinds: string[]; sources: string[];
        }[];
      };
      allergen_save_ingredient: { Args: { p_ingredient: string; p_items: Json; p_seen?: Json }; Returns: undefined };
      allergen_update_ingredient: { Args: { p_ingredient: string; p_details: Json; p_seen?: Json }; Returns: undefined };
      allergen_update_recipe: { Args: { p_recipe: string; p_details: Json; p_seen?: Json }; Returns: undefined };
      allergen_write_cross_contact: {
        Args: { p_recipe: string; p_allergen: string; p_kinds: string[] | null; p_note: string | null; p_seen?: Json; p_remove?: boolean };
        Returns: undefined;
      };
      allergen_menu_save: {
        Args: { p_org: string; p_menu: string | null; p_name: string; p_recipes: string[]; p_seen?: Json };
        Returns: string;
      };
      allergen_menu_archive: { Args: { p_org: string; p_menu: string }; Returns: undefined };
      allergen_approve: {
        Args: { p_recipe: string; p_note?: string | null; p_expected?: string | null };
        Returns: number;
      };
      allergen_fingerprint: { Args: { p_recipe: string }; Returns: string };
      create_handover: {
        Args: {
          p_org: string;
          p_location: string;
          p_department: string | null;
          p_shift_label: string;
          p_notes: string | null;
          p_items: Json;
        };
        Returns: string;
      };
      create_invitation: {
        Args: {
          p_org: string;
          p_email: string;
          p_role: string;
          p_location: string | null;
          p_token_hash: string;
          p_departments?: string[] | null;
        };
        Returns: string;
      };
      invite_import: {
        Args: { p_org: string; p_rows: Json };
        Returns: number;
      };
      delete_member: {
        Args: { p_membership: string; p_reason?: string };
        Returns: undefined;
      };
      au_save_template: {
        Args: {
          p_organisation_id: string;
          p_template_id: string | null;
          p_location_id: string | null;
          p_name: string;
          p_description: string | null;
          p_category: string;
          p_pass_mark: number;
          p_frequency: string;
          p_questions: Json;
          p_seen?: string | null;
        };
        Returns: string;
      };
      au_set_template_archived: { Args: { p_template: string; p_archived: boolean }; Returns: undefined };
      au_start_run: {
        Args: { p_template: string; p_location: string; p_client_id?: string | null };
        Returns: string;
      };
      au_record_answer: {
        Args: {
          p_run: string;
          p_question: string;
          p_result: string;
          p_note: string | null;
          p_photo_path: string | null;
          p_action_owner: string | null;
          p_action_due_on: string | null;
          p_client_id: string;
          p_answered_at?: string | null;
        };
        Returns: undefined;
      };
      au_submit_run: { Args: { p_run: string; p_summary?: string | null }; Returns: undefined };
      au_approve_run: { Args: { p_run: string; p_note?: string | null }; Returns: undefined };
      au_cancel_run: { Args: { p_run: string }; Returns: undefined };
      au_manage_action: {
        Args: { p_action: string; p_assigned_to: string; p_due_on: string };
        Returns: undefined;
      };
      au_set_action_status: {
        Args: { p_action: string; p_status: string; p_note?: string | null; p_photo_path?: string | null };
        Returns: undefined;
      };
      au_schedule: {
        Args: { p_organisation_id: string };
        Returns: {
          template_id: string; template_name: string; category: string; frequency: string;
          location_id: string; location_name: string; last_submitted_at: string | null;
          last_score: number | null; last_passed: boolean | null; next_due_on: string;
          in_progress_run: string | null;
        }[];
      };
      hk_save_room_type: {
        Args: {
          p_org: string; p_room_type_id: string | null; p_location_id: string | null; p_name: string;
          p_clean_template_id: string | null; p_inspect_template_id: string | null;
          p_standard_minutes: number | null;
        };
        Returns: string;
      };
      hk_set_room_type_archived: {
        Args: { p_org: string; p_room_type_id: string; p_archived: boolean };
        Returns: undefined;
      };
      hk_save_room: {
        Args: {
          p_org: string; p_room_id: string | null; p_location_id: string | null; p_room_type_id: string;
          p_number: string; p_floor: string | null; p_zone: string | null; p_department_id: string | null;
        };
        Returns: string;
      };
      hk_add_rooms: {
        Args: {
          p_org: string; p_location_id: string; p_room_type_id: string; p_numbers: string[];
          p_floor: string | null; p_zone: string | null; p_department_id: string | null;
        };
        Returns: number;
      };
      hk_set_room_archived: { Args: { p_org: string; p_room_id: string; p_archived: boolean }; Returns: undefined };
      hk_save_settings:
        | {
            Args: {
              p_org: string; p_location_id: string; p_inspection_required: boolean; p_occupancy_by_view: boolean;
              p_check_in_time: string;
            };
            Returns: undefined;
          }
        | {
            Args: {
              p_org: string; p_location_id: string; p_inspection_required: boolean; p_occupancy_by_view: boolean;
              p_check_in_time: string; p_lost_keep_days: number;
            };
            Returns: undefined;
          };
      hk_report_fault: {
        Args: {
          p_org: string; p_room_id: string; p_title: string; p_details: string | null; p_priority: string;
          p_out_of_order: boolean; p_client_id: string | null;
        };
        Returns: string;
      };
      hk_log_lost_item: {
        Args: {
          p_org: string; p_location_id: string; p_room_id: string | null; p_description: string; p_category: string;
          p_storage_location: string | null; p_found_at: string | null; p_client_id: string | null;
        };
        Returns: string;
      };
      hk_set_lost_status: {
        Args: { p_org: string; p_item_id: string; p_status: string; p_note: string | null };
        Returns: undefined;
      };
      hk_set_lost_owner: {
        Args: { p_org: string; p_item_id: string; p_owner_name: string | null; p_owner_contact: string | null };
        Returns: undefined;
      };
      hk_lost_owner: {
        Args: { p_org: string; p_item_id: string };
        Returns: { owner_name: string | null; owner_contact: string | null }[];
      };
      hk_settings_for: {
        Args: { p_org: string; p_location_id: string };
        Returns: { inspection_required: boolean; occupancy_by_view: boolean; check_in_time: string }[];
      };
      hk_start_clean: { Args: { p_org: string; p_room_id: string; p_client_id: string }; Returns: string | null };
      hk_finish_clean: { Args: { p_org: string; p_room_id: string; p_client_id: string }; Returns: undefined };
      hk_start_inspection: {
        Args: { p_org: string; p_room_id: string; p_client_id: string };
        Returns: string | null;
      };
      hk_inspect: {
        Args: { p_org: string; p_room_id: string; p_passed: boolean; p_note: string | null; p_client_id: string };
        Returns: undefined;
      };
      hk_assign: { Args: { p_org: string; p_room_ids: string[]; p_membership_id: string | null }; Returns: number };
      hk_set_priority: { Args: { p_org: string; p_room_ids: string[]; p_priority: number }; Returns: number };
      hk_set_occupancy: { Args: { p_org: string; p_room_id: string; p_occupancy: string }; Returns: undefined };
      hk_set_service: {
        Args: { p_org: string; p_room_id: string; p_service: string; p_note: string | null };
        Returns: undefined;
      };
      hk_assignees: {
        Args: { p_org: string; p_location_id: string };
        Returns: { membership_id: string; user_id: string; name: string; on_shift: boolean }[];
      };
      hk_board: {
        Args: { p_org: string; p_location_id: string };
        Returns: {
          room_id: string; number: string; floor: string | null; zone: string | null; department_id: string | null;
          room_type_id: string; room_type_name: string; standard_minutes: number | null; occupancy: string;
          cleanliness: string; service: string; priority: number; assigned_to: string | null; note: string | null;
          current_run_id: string | null; current_run_kind: "clean" | "inspect" | null;
          last_cleaned_at: string | null; last_inspected_at: string | null; updated_at: string;
        }[];
      };
      spa_save_settings: {
        Args: { p_org: string; p_location: string; p_department: string | null; p_idle_minutes: number };
        Returns: undefined;
      };
      spa_save_room: {
        Args: {
          p_org: string; p_id: string | null; p_location: string; p_name: string; p_kind: string; p_archived: boolean;
        };
        Returns: string;
      };
      spa_save_treatment: {
        Args: {
          p_org: string; p_id: string | null; p_location: string; p_name: string; p_minutes: number;
          p_needs_consultation: boolean; p_external_code: string | null; p_archived: boolean;
        };
        Returns: string;
      };
      spa_set_therapist_treatments: {
        Args: { p_org: string; p_membership: string; p_treatments: string[]; p_location?: string };
        Returns: undefined;
      };
      spa_publish_consent_form: {
        Args: { p_org: string; p_location: string; p_title: string; p_body: string };
        Returns: string;
      };
      spa_publish_consult_form: { Args: { p_org: string; p_location: string; p_questions: Json }; Returns: string };
      spa_book: {
        Args: {
          p_org: string; p_location: string; p_treatment: string; p_therapist: string; p_room: string;
          p_starts_at: string; p_guest_name: string; p_guest_stay_ref: string | null;
        };
        Returns: string;
      };
      spa_move: {
        Args: {
          p_org: string; p_appointment: string; p_therapist: string; p_room: string; p_starts_at: string; p_seen?: Json;
        };
        Returns: undefined;
      };
      spa_set_status: { Args: { p_org: string; p_appointment: string; p_status: string; p_seen?: string }; Returns: undefined };
      spa_record_consent: { Args: { p_org: string; p_appointment: string; p_given: boolean }; Returns: string };
      spa_consult_status: { Args: { p_org: string; p_appointment: string }; Returns: string };
      spa_save_opening_hours: { Args: { p_org: string; p_location: string; p_rows: Json }; Returns: undefined };
      spa_save_closure: {
        Args: { p_org: string; p_location: string; p_on: string; p_reason: string | null };
        Returns: string;
      };
      spa_delete_closure: { Args: { p_org: string; p_id: string }; Returns: undefined };
      spa_save_equipment: {
        Args: {
          p_org: string; p_id: string | null; p_location: string; p_name: string; p_quantity: number;
          p_archived: boolean;
        };
        Returns: string;
      };
      spa_save_treatment_extras: { Args: { p_org: string; p_treatment: string; p_extras: Json }; Returns: undefined };
      spa_save_room_capacity: { Args: { p_org: string; p_room: string; p_capacity: number }; Returns: undefined };
      spa_save_booking_settings: {
        Args: { p_org: string; p_location: string; p_turnover: number; p_retention: number };
        Returns: undefined;
      };
      spa_save_online: { Args: { p_org: string; p_location: string; p_payload: Json }; Returns: undefined };
      spa_save_online_sites: {
        Args: { p_org: string; p_location: string; p_origins: string[] };
        Returns: undefined;
      };
      spa_public_menu: { Args: { p_slug: string }; Returns: Json };
      spa_public_times: {
        Args: { p_slug: string; p_on: string; p_key: string; p_party: number };
        Returns: string[];
      };
      spa_public_frame: { Args: { p_slug: string }; Returns: string[] };
      spa_public_challenge: { Args: Record<string, never>; Returns: Json };
      spa_public_request: {
        Args: {
          p_slug: string;
          p_payload: Json;
          p_challenge: string;
          p_signature: string;
          p_solution: string;
        };
        Returns: Json;
      };
      spa_public_view: { Args: { p_token: string }; Returns: Json };
      spa_public_cancel: { Args: { p_token: string }; Returns: undefined };
      spa_save_package: {
        Args: { p_org: string; p_id: string | null; p_location: string; p_payload: Json };
        Returns: string;
      };
      spa_booking_summary: {
        Args: { p_org: string; p_locations: string[] | null; p_from: string; p_to: string };
        Returns: Json;
      };
      spa_booking_contact: { Args: { p_org: string; p_booking: string }; Returns: Json };
      spa_waitlist_contact: {
        Args: { p_org: string; p_ids: string[] };
        Returns: { id: string; guest_email: string | null; guest_phone: string | null; notes: string | null }[];
      };
      spa_book_booking: {
        Args: { p_org: string; p_location: string; p_payload: Json };
        Returns: Json;
      };
      spa_availability: {
        Args: { p_org: string; p_location: string; p_on: string; p_treatment: string };
        Returns: { starts_at: string; therapist_ids: string[] | null; room_ids: string[] | null }[];
      };
      spa_set_booking_status: {
        Args: { p_org: string; p_booking: string; p_status: string; p_seen_arrived?: number };
        Returns: undefined;
      };
      spa_confirm_booking: { Args: { p_org: string; p_booking: string; p_confirmed: boolean }; Returns: undefined };
      spa_move_group: {
        Args: {
          p_org: string; p_appointment: string; p_therapist: string | null; p_room: string; p_starts_at: string;
          p_seen: Json;
        };
        Returns: number;
      };
      spa_block_time: {
        Args: {
          p_org: string; p_location: string; p_rooms: string[] | null; p_therapists: string[] | null;
          p_starts_at: string; p_ends_at: string; p_reason: string | null; p_force: boolean;
        };
        Returns: string[];
      };
      spa_edit_block: {
        Args: {
          p_org: string; p_block: string; p_room: string | null; p_therapist: string | null;
          p_starts_at: string; p_ends_at: string; p_reason: string | null; p_force: boolean; p_seen: Json;
        };
        Returns: undefined;
      };
      spa_unblock_time: {
        Args: { p_org: string; p_block: string; p_seen?: Json | null }; Returns: undefined;
      };
      spa_book_many: {
        Args: {
          p_org: string; p_location: string; p_treatment: string; p_room: string; p_starts_at: string;
          p_bookings: Json;
        };
        Returns: Json;
      };
      spa_issue_voucher: { Args: { p_org: string; p_payload: Json }; Returns: Json };
      spa_void_voucher: { Args: { p_org: string; p_id: string; p_reason: string }; Returns: undefined };
      spa_voucher_lookup: { Args: { p_org: string; p_code: string }; Returns: Json };
      spa_restore_voucher: { Args: { p_org: string; p_booking: string }; Returns: undefined };
      spa_save_waitlist: {
        Args: { p_org: string; p_id: string | null; p_location: string | null; p_payload: Json };
        Returns: string;
      };
      spa_set_waitlist_status: {
        Args: { p_org: string; p_id: string; p_status: string };
        Returns: undefined;
      };
      spa_to_post: {
        Args: { p_org: string; p_location: string };
        Returns: {
          booking_id: string; ref: string; guest_stay_ref: string | null; total_pence: number;
          completed_on: string | null;
        }[];
      };
      spa_my_locations: { Args: { p_org: string }; Returns: string[] };
      spa_mark_posted: { Args: { p_org: string; p_booking: string }; Returns: undefined };
      spa_booking_export: { Args: { p_org: string; p_booking: string }; Returns: Json };
      spa_booking_erase: { Args: { p_org: string; p_booking: string }; Returns: undefined };
      spa_set_consultations: {
        Args: {
          p_org: string; p_location: string; p_enabled: boolean; p_retention_months: number;
          p_dpia_signed_off: boolean;
        };
        Returns: undefined;
      };
      spa_consult_enter: { Args: { p_org: string; p_appointment: string; p_answers: Json }; Returns: undefined };
      spa_consult_open: { Args: { p_org: string; p_appointment: string }; Returns: Json };
      spa_consult_decide: {
        Args: { p_org: string; p_appointment: string; p_decision: string; p_note: string | null };
        Returns: undefined;
      };
      spa_consult_export: { Args: { p_org: string; p_appointment: string }; Returns: Json };
      spa_consult_erase: { Args: { p_org: string; p_appointment: string }; Returns: undefined };
      spa_consult_log: {
        Args: { p_org: string; p_from: string; p_to: string };
        Returns: { at: string; action: string; appointment_id: string; actor_name: string | null }[];
      };
      spa_import: {
        Args: { p_org: string; p_connection: string; p_location: string; p_rows: Json };
        Returns: Json;
      };
      spa_assign_import: {
        Args: { p_org: string; p_appointment: string; p_therapist: string | null; p_room: string | null };
        Returns: undefined;
      };
      st_save_supplier: {
        Args: {
          p_organisation_id: string;
          p_supplier_id: string | null;
          p_name: string;
          p_contact_name: string | null;
          p_phone: string | null;
          p_email: string | null;
          p_account_ref: string | null;
          p_order_days: string | null;
          p_notes: string | null;
          p_address?: string | null;
        };
        Returns: string;
      };
      st_set_supplier_archived: {
        Args: { p_organisation_id: string; p_supplier_id: string; p_archived: boolean };
        Returns: undefined;
      };
      st_save_item: {
        Args: {
          p_organisation_id: string;
          p_item_id: string | null;
          p_location_id: string | null;
          p_name: string;
          p_category: string;
          p_unit: string;
          p_storage_area: string | null;
          p_supplier_id: string | null;
          p_supplier_code: string | null;
          p_unit_cost_pence: number;
          p_par_level: number | null;
          p_reorder_level: number | null;
          p_opening_quantity?: number | null;
          p_unit_cost_exact?: number | null;
        };
        Returns: string;
      };
      st_set_item_archived: {
        Args: { p_organisation_id: string; p_item_id: string; p_archived: boolean };
        Returns: undefined;
      };
      st_waste_week: {
        Args: { p_location_id: string; p_organisation_id: string; p_week_start: string }
        Returns: {
          item_id: string
          prev_value_pence: number
          quantity: number
          records: number
          value_pence: number
        }[]
      }
      st_record_waste: {
        Args: {
          p_organisation_id: string;
          p_item_id: string;
          p_quantity: number;
          p_reason: string;
          p_note: string | null;
          p_client_id: string;
          p_occurred_at?: string | null;
        };
        Returns: string;
      };
      st_book_delivery: {
        Args: {
          p_organisation_id: string;
          p_location_id: string;
          p_supplier_id: string | null;
          p_reference: string | null;
          p_lines: Json;
          p_client_id: string;
          p_occurred_at?: string | null;
          p_order_id?: string | null;
        };
        Returns: string;
      };
      st_save_order: {
        Args: {
          p_organisation_id: string; p_location_id: string; p_supplier_id: string; p_lines: Json;
          p_expected_on: string | null; p_client_id: string;
        };
        Returns: string;
      };
      st_cancel_order: { Args: { p_organisation_id: string; p_order_id: string }; Returns: string };
      st_open_orders: { Args: { p_organisation_id: string; p_location_id: string }; Returns: Json };
      st_adjust: {
        Args: {
          p_organisation_id: string;
          p_item_id: string;
          p_change: number;
          p_reason: string;
          p_note: string;
          p_client_id: string;
        };
        Returns: string;
      };
      st_start_stocktake: {
        Args: { p_organisation_id: string; p_location_id: string; p_category: string | null; p_client_id: string | null };
        Returns: string;
      };
      st_record_count: {
        Args: {
          p_organisation_id: string;
          p_stocktake_id: string;
          p_item_id: string;
          p_quantity: number;
          p_client_id: string;
          p_counted_at?: string | null;
        };
        Returns: undefined;
      };
      st_submit_stocktake: {
        Args: { p_organisation_id: string; p_stocktake_id: string; p_note: string | null };
        Returns: undefined;
      };
      st_cancel_stocktake: { Args: { p_organisation_id: string; p_stocktake_id: string }; Returns: undefined };
      st_approve_stocktake: {
        Args: { p_organisation_id: string; p_stocktake_id: string; p_note: string | null };
        Returns: undefined;
      };
      st_item_costs: {
        Args: { p_organisation_id: string; p_location_id?: string | null };
        Returns: { item_id: string; unit_cost_pence: number; unit_cost_exact: number }[];
      };
      st_stocktake_lines: {
        Args: { p_organisation_id: string; p_stocktake_id: string };
        Returns: {
          item_id: string; expected: number; counted: number; difference: number; value_pence: number | null;
          moved: number;
        }[];
      };
      ev_save_space: {
        Args: {
          p_organisation_id: string; p_space_id: string | null; p_location_id: string | null; p_name: string;
          p_capacity_seated: number | null; p_capacity_standing: number | null; p_notes: string | null;
        };
        Returns: string;
      };
      ev_set_space_archived: {
        Args: { p_organisation_id: string; p_space_id: string; p_archived: boolean };
        Returns: undefined;
      };
      ev_save_event: {
        Args: {
          p_organisation_id: string; p_event_id: string | null; p_location_id: string | null;
          p_space_id: string | null; p_title: string; p_event_type: string; p_starts_at: string; p_ends_at: string;
          p_guests: number; p_final_numbers_due: string | null; p_layout: string | null; p_team_notes: string | null;
          p_coordinator_id: string | null; p_details: Json;
        };
        Returns: string;
      };
      ev_book_enquiry: {
        Args: {
          p_organisation_id: string; p_enquiry_id: string; p_space_id: string | null; p_title: string;
          p_event_type: string; p_starts_at: string; p_ends_at: string; p_guests: number;
          p_final_numbers_due: string | null; p_layout: string | null; p_team_notes: string | null;
          p_coordinator_id: string | null; p_details: Json;
        };
        Returns: string;
      };
      ev_answer_enquiry: { Args: { p_org: string; p_enquiry: string; p_status: string }; Returns: undefined };
      ev_save_online: { Args: { p_org: string; p_location: string; p_payload: Json }; Returns: undefined };
      ev_save_online_sites: { Args: { p_org: string; p_location: string; p_origins: string[] }; Returns: undefined };
      ev_save_seller: { Args: { p_org: string; p_location: string; p_payload: Json }; Returns: undefined };
      ev_save_price: { Args: { p_org: string; p_location: string; p_item: string | null; p_payload: Json }; Returns: string };
      ev_archive_price: { Args: { p_org: string; p_item: string; p_archived: boolean }; Returns: undefined };
      ev_save_terms: { Args: { p_org: string; p_location: string; p_sections: Json }; Returns: number };
      ev_save_draft: { Args: { p_org: string; p_event: string; p_kind: string; p_content: Json; p_seen: string | null }; Returns: undefined };
      ev_save_invoice_settings: { Args: { p_org: string; p_location: string; p_payload: Json }; Returns: undefined };
      ev_save_invoice_draft: {
        Args: { p_org: string; p_event: string; p_kind: string; p_content: Json; p_seen: string | null };
        Returns: undefined;
      };
      ev_preview_invoice: { Args: { p_org: string; p_event: string; p_kind: string }; Returns: Json };
      ev_discard_invoice_draft: { Args: { p_org: string; p_event: string; p_kind: string }; Returns: undefined };
      ev_issue_invoice: { Args: { p_org: string; p_event: string; p_kind: string; p_check: string }; Returns: Json };
      ev_invoice_states: {
        Args: { p_org: string; p_event: string };
        Returns: {
          invoice_id: string;
          kind: string;
          number: string;
          issued_on: string;
          due_on: string | null;
          state: string;
          total_pence: number | null;
          balance_pence: number | null;
          stands: boolean;
        }[];
      };
      ev_invoice_list: {
        Args: { p_org: string; p_location: string };
        Returns: {
          invoice_id: string;
          event_id: string;
          kind: string;
          number: string;
          seq: number;
          issued_on: string;
          due_on: string | null;
          total_pence: number;
          credited_pence: number;
          paid_pence: number;
          balance_pence: number;
          state: string;
          client: string;
          event_title: string;
          event_on: string;
        }[];
      };
      ev_record_payment: {
        Args: {
          p_org: string;
          p_invoice: string;
          p_amount: number;
          p_on: string;
          p_method: string;
          p_reference: string;
          p_refund: boolean;
          p_over: boolean;
          p_seen: number;
        };
        Returns: string;
      };
      ev_reverse_payment: { Args: { p_org: string; p_payment: string; p_reason: string }; Returns: undefined };
      ev_preview_document: { Args: { p_org: string; p_event: string; p_kind: string }; Returns: Json };
      ev_document_states: { Args: { p_org: string; p_event: string }; Returns: { document_id: string; state: string }[] };
      ev_issue_document: { Args: { p_org: string; p_event: string; p_kind: string; p_check: string }; Returns: Json };
      ev_new_document_link: { Args: { p_org: string; p_document: string }; Returns: string };
      ev_withdraw_document: { Args: { p_org: string; p_document: string }; Returns: undefined };
      ev_record_signature: {
        Args: { p_org: string; p_document: string; p_name: string; p_on: string };
        Returns: undefined;
      };
      ev_document_to_sheet: { Args: { p_org: string; p_document: string }; Returns: number };
      ev_public_document: { Args: { p_token: string }; Returns: Json };
      ev_public_accept: {
        Args: { p_token: string; p_name: string; p_challenge: string; p_signature: string; p_solution: string };
        Returns: Json;
      };
      ev_public_form: { Args: { p_slug: string }; Returns: Json };
      ev_public_frame: { Args: { p_slug: string }; Returns: string[] };
      ev_public_challenge: { Args: Record<string, never>; Returns: Json };
      ev_public_enquire: {
        Args: { p_slug: string; p_payload: Json; p_challenge: string; p_signature: string; p_solution: string };
        Returns: Json;
      };
      ev_set_status: {
        Args: { p_organisation_id: string; p_event_id: string; p_status: string; p_reason: string | null };
        Returns: undefined;
      };
      ev_set_final_numbers: {
        Args: { p_organisation_id: string; p_event_id: string; p_final_guests: number | null };
        Returns: undefined;
      };
      ev_set_hold: {
        Args: { p_organisation_id: string; p_event_id: string; p_hold_until: string | null };
        Returns: undefined;
      };
      ev_save_sheet: {
        Args: { p_organisation_id: string; p_event_id: string; p_lines: Json; p_dietary: Json; p_seen?: string[] | null; p_dietary_seen?: Json; p_lines_seen?: Json };
        Returns: undefined;
      };
      ev_issue_sheet: {
        Args: { p_organisation_id: string; p_event_id: string; p_change_note: string | null };
        Returns: number;
      };
      ev_save_task: {
        Args: {
          p_organisation_id: string; p_task_id: string | null; p_event_id: string | null; p_title: string;
          p_due_on: string; p_assignee_id: string | null;
        };
        Returns: string;
      };
      ev_set_task_done: {
        Args: { p_organisation_id: string; p_task_id: string; p_done: boolean };
        Returns: undefined;
      };
      ev_delete_task: { Args: { p_organisation_id: string; p_task_id: string }; Returns: undefined };
      ev_save_field: {
        Args: { p_organisation_id: string; p_field_id: string | null; p_name: string };
        Returns: string;
      };
      ev_set_field_archived: {
        Args: { p_organisation_id: string; p_field_id: string; p_archived: boolean };
        Returns: undefined;
      };
      ev_move_field: {
        Args: { p_organisation_id: string; p_field_id: string; p_direction: string };
        Returns: undefined;
      };
      ev_save_field_values: {
        Args: { p_organisation_id: string; p_event_id: string; p_values: Json };
        Returns: undefined;
      };
      ev_save_template: {
        Args: {
          p_organisation_id: string; p_template_id: string | null; p_name: string; p_event_type: string | null;
          p_field_values: Json; p_lines: Json;
        };
        Returns: string;
      };
      ev_set_template_archived: {
        Args: { p_organisation_id: string; p_template_id: string; p_archived: boolean };
        Returns: undefined;
      };
      ev_template_choices: {
        Args: { p_organisation_id: string };
        Returns: { id: string; name: string; event_type: string | null; line_count: number }[];
      };
      ev_apply_template: {
        Args: { p_organisation_id: string; p_event_id: string; p_template_id: string };
        Returns: Json;
      };
      ev_sheet_lines_for_editor: {
        Args: { p_organisation_id: string; p_event_id: string };
        Returns: {
          id: string; position: number; section: string; at_time: string | null; description: string;
          quantity: number | null; notes: string | null; priced: boolean; unit_price_pence: number | null;
        }[];
      };
      ev_set_sheet_readers: {
        Args: { p_organisation_id: string; p_event_id: string; p_department_ids: string[]; p_user_ids: string[] };
        Returns: undefined;
      };
      ev_reader_options: {
        Args: { p_organisation_id: string; p_event_id: string };
        Returns: Json;
      };
      ev_add_menu: {
        Args: { p_organisation_id: string; p_event_id: string; p_file_path: string; p_file_name: string };
        Returns: number;
      };
      ev_withdraw_menu: {
        Args: { p_organisation_id: string; p_menu_id: string };
        Returns: undefined;
      };
      report_events: {
        Args: { p_org: string; p_from: string; p_to: string; p_location?: string | null };
        Returns: Json;
      };
      report_event_enquiries: {
        Args: { p_org: string; p_from: string; p_to: string; p_location?: string | null };
        Returns: Json;
      };
      report_stock: {
        Args: { p_org: string; p_from: string; p_to: string; p_location?: string | null };
        Returns: Json;
      };
      report_audits: {
        Args: { p_org: string; p_from: string; p_to: string; p_location?: string | null };
        Returns: Json;
      };
      mt_manage_job: {
        Args: {
          p_job: string;
          p_priority: string;
          p_assigned_to: string | null;
          p_contractor: string | null;
          p_due_on: string | null;
        };
        Returns: undefined;
      };
      mt_set_job_status: {
        Args: { p_job: string; p_status: string; p_text?: string | null; p_cost_pence?: number | null };
        Returns: undefined;
      };
      mt_import_fs_equipment: { Args: { p_organisation_id: string }; Returns: number };
      set_member_departments: {
        Args: {
          p_membership: string;
          p_location: string;
          p_departments: string[] | null;
          p_primary?: string | null;
        };
        Returns: undefined;
      };
      set_member_dates: {
        Args: {
          p_membership: string;
          p_starts_on: string | null;
          p_ends_on: string | null;
          p_end_now?: boolean;
          p_reason?: string | null;
        };
        Returns: string;
      };
      member_dates_list: {
        Args: { p_org: string };
        Returns: {
          membership_id: string;
          full_name: string;
          status: string;
          starts_on: string | null;
          ends_on: string | null;
          reason: string | null;
        }[];
      };
      staff_turnover: {
        Args: { p_org: string; p_from: string; p_to: string };
        Returns: { headcount_start: number; headcount_end: number; leavers: number }[];
      };
      reactivate_member: {
        Args: { p_membership: string; p_starts_on?: string };
        Returns: undefined;
      };
      // Finance (migrations 20270110100010 to 20270110100060; only what the screens call).
      fin_setup: { Args: { p_org: string }; Returns: Json };
      fin_so_far: {
        Args: { p_org: string; p_location: string | null; p_month: string };
        Returns: Json;
      };
      fin_start_budget: { Args: { p_org: string; p: Json }; Returns: string };
      fin_save_budget_lines: {
        Args: { p_org: string; p_id: string; p_lines: Json; p_replace_hidden?: boolean };
        Returns: undefined;
      };
      fin_save_budget_assumptions: {
        Args: { p_org: string; p_id: string; p: Json };
        Returns: undefined;
      };
      fin_save_budget_purchase: {
        Args: { p_org: string; p_id: string; p: Json };
        Returns: undefined;
      };
      fin_ask_budget_part: {
        Args: {
          p_org: string;
          p_id: string;
          p_area: string;
          p_department: string | null;
          p_person: string | null;
        };
        Returns: undefined;
      };
      fin_ready_budget_part: {
        Args: {
          p_org: string;
          p_id: string;
          p_area: string;
          p_ready: boolean;
          p_seen?: number | null;
        };
        Returns: undefined;
      };
      fin_move_budget: {
        Args: {
          p_org: string;
          p_id: string;
          p_to: string;
          p_reason?: string | null;
          p_confirm?: boolean;
          p_seen?: number | null;
        };
        Returns: undefined;
      };
      fin_delete_budget: {
        Args: { p_org: string; p_id: string; p_seen?: number | null };
        Returns: undefined;
      };
      fin_budget_list: { Args: { p_org: string }; Returns: Json };
      fin_budget: { Args: { p_org: string; p_id: string }; Returns: Json };
      fin_budget_rows: {
        Args: { p_org: string; p_location: string | null; p_from: string; p_to: string };
        Returns: Json;
      };
      fin_unentered: {
        Args: { p_org: string; p_location: string | null; p_from: string; p_to: string };
        Returns: {
          location_id: string | null;
          anywhere: boolean;
          month: string;
          line: string;
          area: string;
        }[];
      };
      fin_set_nothing_spent: {
        Args: {
          p_org: string;
          p_location: string | null;
          p_line: string;
          p_month: string;
          p_nothing?: boolean;
        };
        Returns: undefined;
      };
      fin_budget_to_rota: {
        Args: { p_org: string; p_id: string; p_accept?: boolean; p_replace?: boolean };
        Returns: { week_start: string; amount_pence: number; now_pence: number | null }[];
      };
      fin_save_settings: { Args: { p_org: string; p: Json }; Returns: undefined };
      fin_set_source: {
        Args: {
          p_org: string;
          p_location: string;
          p_figure: string;
          p_owner: string | null;
          p_provider: string | null;
          p_from?: string | null;
          p_confirm_stops?: boolean;
        };
        Returns: undefined;
      };
      fin_set_not_used: {
        Args: {
          p_org: string;
          p_location: string | null;
          p_line: string;
          p_state: string;
          p_from?: string | null;
          p_confirm_later?: boolean;
        };
        Returns: undefined;
      };
      fin_save_bill: { Args: { p_org: string; p: Json }; Returns: string };
      fin_void_bill: { Args: { p_org: string; p_id: string; p_reason: string }; Returns: undefined };
      fin_bills: {
        Args: {
          p_org: string;
          p_location: string | null;
          p_from: string | null;
          p_to: string | null;
          p_list?: string;
        };
        Returns: {
          id: string;
          location_id: string | null;
          company_id: string;
          supplier_id: string | null;
          supplier_name: string;
          reference: string | null;
          bill_date: string;
          due_date: string | null;
          from_month: string;
          to_month: string;
          line: string;
          area: string;
          net_pence: number;
          vat_pence: number;
          is_credit: boolean;
          is_capital: boolean;
          one_off: boolean;
          one_off_reason: string | null;
          note: string | null;
          created_at: string;
          voided_at: string | null;
          void_reason: string | null;
          seen: string;
          people: number | null;
          paid_pence: number | null;
          left_pence: number | null;
          pay_state: string | null;
          approval: string;
        }[];
      };
      fin_bills_to_approve: {
        Args: { p_org: string; p_location?: string | null };
        Returns: Json;
      };
      fin_decide_bill: {
        Args: { p_org: string; p_bill: string; p_seen: string; p_decision: string; p_note?: string | null };
        Returns: undefined;
      };
      fin_pay_bills: {
        Args: {
          p_org: string;
          p_paid_on: string;
          p_method: string;
          p_reference: string | null;
          p_items: Json;
        };
        Returns: number;
      };
      fin_use_credit: {
        Args: { p_org: string; p_credit: string; p_bill: string; p_amount: number; p_credit_seen: string; p_bill_seen: string };
        Returns: string;
      };
      fin_reverse_payment: {
        Args: { p_org: string; p_id: string; p_reason: string };
        Returns: undefined;
      };
      fin_mark_unpaid: {
        Args: { p_org: string; p_bill: string; p_owed?: boolean };
        Returns: undefined;
      };
      fin_ask_more: {
        Args: { p_org: string; p_id: string; p_pence: number; p_reason: string; p_seen: number };
        Returns: undefined;
      };
      fin_assets: {
        Args: { p_org: string; p_location: string | null };
        Returns: {
          id: string;
          location_id: string | null;
          company_id: string;
          purchase_id: string | null;
          equipment_id: string | null;
          name: string;
          area: string;
          bought_on: string | null;
          in_use_from: string;
          cost_pence: number;
          end_value_pence: number;
          life_months: number;
          written_down_pence: number | null;
          intangible: boolean;
          value_pence: number;
          month_pence: number;
          months_left: number;
          caught_up_in: string | null;
          gone_on: string | null;
          gone_reason: string | null;
          sold_pence: number | null;
          result_pence: number | null;
          fixed: boolean;
          seen: string;
        }[];
      };
      fin_capex_check: {
        Args: { p_org: string; p_company: string; p_year: string };
        Returns: Json;
      };
      fin_cash_flow: {
        Args: { p_org: string; p_company?: string | null };
        Returns: Json;
      };
      fin_cash_setup: {
        Args: { p_org: string; p_company?: string | null };
        Returns: Json;
      };
      fin_end_cash_plan: {
        Args: { p_org: string; p_id: string };
        Returns: undefined;
      };
      fin_expect_invoice: {
        Args: { p_org: string; p_invoice: string; p_day: string | null };
        Returns: undefined;
      };
      fin_save_balances: {
        Args: { p_org: string; p_company: string; p_day: string; p_items: Json; p_has_day: boolean };
        Returns: undefined;
      };
      fin_save_bank_account: {
        Args: { p_org: string; p_company: string; p_id: string | null; p_name: string; p_overdraft_pence: number; p_closed?: boolean };
        Returns: string;
      };
      fin_save_cash_plan: {
        Args: { p_org: string; p_company: string; p: Json };
        Returns: string;
      };
      fin_link_start: {
        Args: { p_org: string; p_company: string; p_provider: string };
        Returns: string;
      };
      fin_link_found: {
        Args: { p_org: string; p_start: string };
        Returns: Json;
      };
      fin_link_choose: {
        Args: { p_org: string; p_start: string; p_external_id: string };
        Returns: string;
      };
      fin_links: {
        Args: { p_org: string };
        Returns: Json;
      };
      fin_link_options: {
        Args: { p_org: string; p_link: string; p_seen: string; p_options: Json };
        Returns: string;
      };
      fin_send_bills: {
        Args: { p_org: string; p_bills: string[] };
        Returns: number;
      };
      fin_send_again: {
        Args: { p_org: string; p_bill: string };
        Returns: number;
      };
      fin_send_answer: {
        Args: { p_org: string; p_bill: string; p_seen: string; p_answer: Json };
        Returns: undefined;
      };
      fin_send_close: {
        Args: { p_org: string; p_bill: string; p_seen: string };
        Returns: undefined;
      };
      fin_send_looked: {
        Args: { p_org: string; p_bill: string; p_kind: string; p_stamp: string };
        Returns: undefined;
      };
      fin_bill_sending: {
        Args: { p_org: string; p_bill: string };
        Returns: Json;
      };
      fin_sends: {
        Args: { p_org: string; p_location?: string };
        Returns: Json;
      };
      fin_bills_kept: {
        Args: { p_org: string };
        Returns: Json;
      };
      fin_links_switch: {
        Args: { p_org: string; p_on: boolean };
        Returns: undefined;
      };
      fin_link_check: {
        Args: { p_org: string; p_link: string };
        Returns: number;
      };
      fin_link_may_end: {
        Args: { p_org: string; p_link: string };
        Returns: boolean;
      };
      fin_link_accounts: {
        Args: { p_org: string };
        Returns: Json;
      };
      fin_link_sort_accounts: {
        Args: { p_org: string; p_company: string; p_answers: Json };
        Returns: undefined;
      };
      fin_link_split: {
        Args: { p_org: string; p_link: string; p_seen: string; p_split: Json };
        Returns: string;
      };
      fin_link_read_now: {
        Args: { p_org: string; p_link: string };
        Returns: undefined;
      };
      fin_link_waiting: {
        Args: { p_org: string };
        Returns: Json;
      };
      fin_link_read_accounts: {
        Args: { p_org: string; p_read: string };
        Returns: {
          location_id: string | null;
          account_key: string;
          name: string;
          section: string;
          amount_pence: number;
          line: string | null;
          area: string | null;
        }[];
      };
      fin_link_places: {
        Args: { p_org: string; p_month?: string };
        Returns: {
          import_id: string;
          location_id: string | null;
          month: string;
          provider: string | null;
          read_at: string;
          live: boolean;
        }[];
      };
      fin_link_left_out: {
        Args: { p_org: string; p_from: string; p_to: string };
        Returns: { location_id: string | null; month: string; bills: number | null }[];
      };
      fin_use_read: {
        Args: { p_org: string; p_read: string; p_seen: string; p_matches?: Json; p_people?: Json };
        Returns: Json;
      };
      fin_link_end: {
        Args: { p_org: string; p_link: string };
        Returns: undefined;
      };
      fin_bill_setup: {
        Args: { p_org: string };
        Returns: Json;
      };
      fin_save_bill_setup: {
        Args: { p_org: string; p: Json };
        Returns: undefined;
      };
      fin_close_setup: {
        Args: { p_org: string; p_location: string };
        Returns: Json;
      };
      fin_save_close_setup: {
        Args: { p_org: string; p_location: string; p_payload: Json };
        Returns: undefined;
      };
      fin_save_till: {
        Args: { p_org: string; p_location: string; p_id: string | null; p_name: string; p_float_pence: number; p_archived: boolean };
        Returns: string;
      };
      fin_send_bill: {
        Args: { p_org: string; p_location: string; p_client_id: string; p_payload: Json };
        Returns: string;
      };
      fin_send_bill_choices: { Args: { p_org: string }; Returns: Json };
      fin_my_sent_bills: { Args: { p_org: string }; Returns: Json };
      fin_bill: { Args: { p_org: string; p_id: string }; Returns: Json };
      fin_bill_photos: { Args: { p_org: string; p_location: string | null }; Returns: Json };
      fin_check_bill: {
        Args: { p_org: string; p_bill: string; p_seen: string; p_payload: Json };
        Returns: undefined;
      };
      fin_decide_line: {
        Args: {
          p_org: string;
          p_bill: string;
          p_seen: string;
          p_line: string;
          p_part: string;
          p_decision: string;
          p_reason?: string | null;
          p_new_cost?: boolean;
        };
        Returns: undefined;
      };
      fin_join_credit: {
        Args: { p_org: string; p_credit: string; p_seen: string; p_claims: string[] };
        Returns: undefined;
      };
      fin_open_deliveries: {
        Args: { p_org: string; p_location?: string | null; p_supplier?: string | null };
        Returns: Json;
      };
      fin_open_repairs: {
        Args: { p_org: string; p_location?: string | null };
        Returns: Json;
      };
      fin_credits_to_chase: {
        Args: { p_org: string; p_location?: string | null; p_supplier?: string | null };
        Returns: Json;
      };
      fin_set_photo_aside: {
        Args: { p_org: string; p_id: string; p_reason: string | null };
        Returns: undefined;
      };
      fin_my_tills: {
        Args: { p_org: string; p_day?: string | null };
        Returns: Json;
      };
      fin_hand_in_count: {
        Args: { p_org: string; p_till: string; p_day: string; p_client_id: string; p_payload: Json };
        Returns: string;
      };
      fin_day: {
        Args: { p_org: string; p_location: string; p_day: string };
        Returns: Json;
      };
      fin_close_month: {
        Args: { p_org: string; p_location: string; p_month: string };
        Returns: Json;
      };
      fin_gross_profit: {
        Args: { p_org: string; p_location: string | null; p_month: string };
        Returns: Json;
      };
      fin_save_stock_value: {
        Args: {
          p_org: string;
          p_location: string;
          p_line: string;
          p_on: string;
          p_pence: number | null;
          p_was_pence?: number | null;
        };
        Returns: undefined;
      };
      fin_save_food_split: {
        Args: {
          p_org: string;
          p_location: string;
          p_month: string;
          p_food_pence: number | null;
          p_drink_pence: number | null;
        };
        Returns: undefined;
      };
      spa_set_voucher_price: {
        Args: { p_org: string; p_id: string; p_price: Json; p_was?: Json };
        Returns: undefined;
      };
      ev_deposit_answers: { Args: { p_org: string; p_invoice: string }; Returns: Json };
      ev_keep_deposit: {
        Args: {
          p_org: string;
          p_invoice: string;
          p_amount: number;
          p_on: string;
          p_seen: number;
        };
        Returns: string;
      };
      ev_take_back_kept: { Args: { p_org: string; p_id: string }; Returns: undefined };
      fin_money_held: {
        Args: { p_org: string; p_location: string | null; p_month: string };
        Returns: Json;
      };
      fin_save_held: {
        Args: {
          p_org: string;
          p_location: string;
          p_kind: string;
          p_on: string;
          p_pence: number | null;
          p_was_pence?: number | null;
        };
        Returns: undefined;
      };
      fin_stock_due: {
        Args: { p_org: string };
        Returns: { location_id: string; count_by: string }[];
      };
      fin_close_left: {
        Args: { p_org: string; p_month: string };
        Returns: Json;
      };
      fin_unsigned_days: {
        Args: { p_org: string; p_location?: string | null; p_except?: string | null };
        Returns: Json;
      };
      fin_save_day: {
        Args: { p_org: string; p_location: string; p_day: string; p_payload: Json; p_version: number };
        Returns: number;
      };
      fin_hand_in_day: {
        Args: { p_org: string; p_location: string; p_day: string; p_version: number };
        Returns: number;
      };
      fin_send_back_day: {
        Args: { p_org: string; p_location: string; p_day: string; p_reason: string; p_version: number };
        Returns: number;
      };
      fin_close_day: {
        Args: { p_org: string; p_location: string; p_day: string; p_version: number; p_seen: string };
        Returns: number;
      };
      fin_reopen_day: {
        Args: { p_org: string; p_location: string; p_day: string; p_reason: string; p_version: number };
        Returns: number;
      };
      fin_save_banking: {
        Args: { p_org: string; p_location: string; p_id: string | null; p_banked_on: string | null; p_pence: number | null; p_reference: string | null };
        Returns: string;
      };
      fin_bill_paid_out: {
        Args: { p_org: string; p_paid_out: string; p: Json };
        Returns: string;
      };
      fin_save_cash_settings: {
        Args: { p_org: string; p_company: string; p: Json };
        Returns: undefined;
      };
      fin_tick_cash: {
        Args: { p_org: string; p_company: string; p_key: string; p_due: string; p_left: boolean };
        Returns: undefined;
      };
      fin_decide_more: {
        Args: { p_org: string; p_id: string; p_yes: boolean; p_reason: string | null; p_seen: number; p_confirm?: boolean };
        Returns: undefined;
      };
      fin_end_order: {
        Args: { p_org: string; p_order: string; p_how: string };
        Returns: undefined;
      };
      fin_keep_asset: {
        Args: { p_org: string; p_id: string };
        Returns: undefined;
      };
      fin_link_bill: {
        Args: { p_org: string; p_bill: string; p_purchase: string | null; p_order?: string | null };
        Returns: undefined;
      };
      fin_move_purchase: {
        Args: { p_org: string; p_id: string; p_to: string; p_reason: string | null; p_seen: number; p_confirm?: boolean; p_on?: string | null };
        Returns: undefined;
      };
      fin_purchase: {
        Args: { p_org: string; p_id: string };
        Returns: Json;
      };
      fin_purchase_bills: {
        Args: { p_org: string; p_id: string };
        Returns: {
          id: string;
          supplier_name: string;
          reference: string | null;
          bill_date: string;
          net_pence: number;
          is_credit: boolean;
          is_capital: boolean;
        }[];
      };
      fin_purchase_budget: {
        Args: { p_org: string; p_location: string | null; p_year: string | null };
        Returns: Json;
      };
      fin_purchases: {
        Args: { p_org: string; p_location: string | null; p_year: string };
        Returns: {
          id: string;
          location_id: string | null;
          name: string;
          area: string;
          kind: string;
          stage: string;
          planned_month: string;
          needed_by: string | null;
          cost_pence: number;
          budget_pence: number | null;
          approved_pence: number | null;
          more_pence: number | null;
          billed_pence: number;
          on_order_pence: number;
          still_needed_pence: number;
          expected_pence: number;
          paid_pence: number | null;
          asked_at: string | null;
          in_use_from: string | null;
          earlier: boolean;
        }[];
      };
      fin_remove_asset: {
        Args: { p_org: string; p_id: string; p_on: string | null; p_sold_pence: number | null; p_reason: string; p_seen: string };
        Returns: undefined;
      };
      fin_save_asset: {
        Args: { p_org: string; p: Json };
        Returns: string;
      };
      fin_save_capex_check: {
        Args: { p_org: string; p_company: string; p_year: string; p_opening: number; p_closing: number; p_depreciation: number; p_gone: number };
        Returns: undefined;
      };
      fin_save_order: {
        Args: { p_org: string; p_id: string; p: Json };
        Returns: string;
      };
      fin_save_purchase: {
        Args: { p_org: string; p: Json };
        Returns: string;
      };
      fin_save_review: {
        Args: { p_org: string; p_id: string; p_months: number; p_benefit_pence: number; p_note: string | null };
        Returns: undefined;
      };
      fin_set_still_needed: {
        Args: { p_org: string; p_id: string; p_pence: number | null; p_seen: number };
        Returns: undefined;
      };
      fin_bill_payments: {
        Args: { p_org: string; p_bill: string };
        Returns: {
          id: string;
          bill_id: string | null;
          paid_on: string;
          amount_pence: number;
          method: string;
          reference: string | null;
          credit_bill_id: string | null;
          other_reference: string | null;
          recorded_by: string | null;
          recorded_at: string;
          reversed_at: string | null;
          reversed_by: string | null;
          reversed_reason: string | null;
          hidden: boolean;
        }[];
      };
      fin_save_regular_cost: { Args: { p_org: string; p: Json }; Returns: string };
      fin_end_regular_cost: {
        Args: { p_org: string; p_id: string; p_to_month: string };
        Returns: undefined;
      };
      fin_regular_costs: {
        Args: { p_org: string; p_location: string | null };
        Returns: {
          id: string;
          location_id: string | null;
          company_id: string;
          name: string;
          line: string;
          area: string;
          net_pence: number;
          from_month: string;
          to_month: string | null;
          replaced_by: string | null;
          people: number | null;
          vat_pence: number | null;
          pay_day: number | null;
          pay_every: number;
          pay_month: number | null;
        }[];
      };
      fin_save_sales: {
        Args: {
          p_org: string;
          p_location: string;
          p_figure: string;
          p_month: string;
          p_net_pence: number | null;
          p_was_pence?: number | null;
        };
        Returns: undefined;
      };
      fin_set_closed_day: {
        Args: { p_org: string; p_location: string; p_day: string; p_reason: string | null };
        Returns: undefined;
      };
      fin_set_month_status: {
        Args: {
          p_org: string;
          p_location: string | null;
          p_month: string;
          p_status: string;
          p_reason: string | null;
          p_confirm_missing_days?: boolean;
          p_confirm_open_days?: boolean;
          p_hidden?: string | null;
        };
        Returns: undefined;
      };
      fin_release_wages: {
        Args: {
          p_org: string;
          p_location: string | null;
          p_month: string;
          p_hidden?: string | null;
        };
        Returns: undefined;
      };
      fin_sales: {
        Args: { p_org: string; p_location: string | null; p_from: string; p_to: string };
        Returns: {
          location_id: string;
          figure: string;
          month: string;
          net_pence: number;
          updated_at: string;
        }[];
      };
      fin_import: {
        Args: {
          p_org: string;
          p_location: string | null;
          p_file_name: string;
          p_accounts: Json;
          p_matches?: Json;
          p_seen?: string | null;
          p_check?: boolean;
          p_own?: Json;
          p_people?: number | null;
        };
        Returns: Json;
      };
      fin_match_accounts: {
        Args: { p_org: string; p_location: string | null; p_matches: Json; p_seen: string | null };
        Returns: number;
      };
      fin_set_import_people: {
        Args: { p_org: string; p_import: string; p_people: number | null; p_seen: string };
        Returns: undefined;
      };
      fin_remove_import: { Args: { p_org: string; p_import: string }; Returns: undefined };
      fin_imports: {
        Args: { p_org: string; p_location: string | null };
        Returns: {
          id: string;
          month: string;
          status: string;
          month_locked: boolean;
          file_name: string | null;
          imported_by: string | null;
          imported_at: string;
          ended_at: string | null;
          accounts: number | null;
          not_matched: number | null;
          total_pence: number | null;
          own_pence: number | null;
          hidden: boolean;
          people: number | null;
          source: string;
        }[];
      };
      fin_accounts_places: {
        Args: { p_org: string; p_month: string };
        Returns: { location_id: string | null }[];
      };
      fin_import_accounts: {
        Args: { p_org: string; p_import: string };
        Returns: {
          account_key: string;
          code: string;
          name: string;
          amount_pence: number;
          line: string | null;
          area: string | null;
        }[];
      };
      fin_refresh: {
        Args: { p_org: string; p_location: string | null; p_month: string; p_force?: boolean };
        Returns: string;
      };
      fin_key_counts: {
        Args: { p_org: string; p_location: string | null; p_month: string };
        Returns: {
          location_id: string;
          days: number;
          rooms_state: string;
          rooms_available: number | null;
          rooms_sold: number | null;
          rooms_missing: number | null;
          covers_state: string;
          covers: number | null;
          covers_missing: number | null;
          hours_state: string;
          minutes: number | null;
        }[];
      };
      fin_missing_days: {
        Args: { p_org: string; p_location: string; p_month: string };
        Returns: { day: string; sales: string[] }[];
      };
      fin_profit_and_loss: {
        Args: { p_org: string; p_location: string | null; p_from: string; p_to: string };
        Returns: {
          location_id: string | null;
          month: string;
          area: string;
          line: string;
          amount_pence: number | null;
          status: string;
          source: string;
          month_status: string;
          changed_since_lock: boolean;
          worked_out_at: string | null;
          lock_missing_days: number | null;
          wage_totals: string;
        }[];
      };
      fs_cleaning_schedule: {
        Args: { p_org: string; p_from: string; p_to: string };
        Returns: {
          task_id: string; location_id: string; title: string; area: string | null;
          frequency: "daily" | "weekly" | "monthly"; period_start: string; period_end: string;
          status: "done" | "late" | "due" | "missed"; signoff_id: string | null;
          signed_by: string | null; signed_at: string | null; note: string | null;
        }[];
      };
      fs_equipment_departments: {
        Args: { p_organisation_id: string };
        Returns: {
          equipment_id: string;
          department_id: string;
          department_kind: string;
          in_use: boolean;
        }[];
      };
      fs_purge_expired: { Args: { p_org: string; p_dry_run?: boolean }; Returns: Json };
      fs_set_supplier_status: {
        Args: { p_organisation_id: string; p_supplier_id: string; p_status: string; p_details: Json };
        Returns: string;
      };
      fs_add_supplier_document: {
        Args: {
          p_organisation_id: string; p_supplier_id: string; p_doc_type: string; p_title: string;
          p_path: string; p_expires_on: string | null;
        };
        Returns: string;
      };
      fs_remove_supplier_document: {
        Args: { p_organisation_id: string; p_document_id: string };
        Returns: undefined;
      };
      fs_haccp_start: {
        Args: { p_org: string; p_location: string; p_nation: string; p_draft: Json };
        Returns: string;
      };
      fs_haccp_save_draft: {
        Args: { p_org: string; p_version: string; p_draft: Json; p_seen?: string | null };
        Returns: string;
      };
      fs_haccp_publish: {
        Args: { p_org: string; p_version: string; p_review_due_on?: string | null; p_seen?: string | null };
        Returns: undefined;
      };
      fs_haccp_new_draft: { Args: { p_org: string; p_plan: string }; Returns: string };
      fs_haccp_record_change: {
        Args: { p_org: string; p_plan: string; p_kind: string; p_note: string };
        Returns: string;
      };
      fs_haccp_ccp_monitoring: {
        Args: { p_org: string; p_version: string; p_from: string; p_to: string };
        Returns: {
          ccp_id: string; expected: number; recorded: number; out_of_range: number;
          missed_cleaning: number; rejected_deliveries: number;
        }[];
      };
      approvals_count: { Args: { p_org: string }; Returns: number };
      action_items: {
        Args: { p_organisation_id: string };
        Returns: {
          kind: string; severity: number; title: string; detail: string;
          due_at: string | null; link: string; ref_id: string; location_id: string | null;
        }[];
      };
      action_centre: {
        Args: { p_org: string };
        Returns: {
          kind: string; base_severity: number; severity: number; escalated: boolean; title: string;
          detail: string; due_at: string | null; link: string; ref_id: string; location_id: string | null;
          owner_id: string | null; owner_name: string | null; snoozed_until: string | null;
          snooze_note: string | null;
        }[];
      };
      set_action_item: {
        Args: {
          p_org: string; p_kind: string; p_ref: string; p_action: string; p_owner?: string | null;
          p_until?: string | null; p_note?: string | null;
        };
        Returns: undefined;
      };
      action_assignees: {
        Args: { p_org: string; p_location?: string | null };
        Returns: { user_id: string; name: string }[];
      };
      log_export: { Args: { p_org: string; p_kind: string; p_detail: Json }; Returns: undefined };
      complete_assigned_qualification: {
        Args: { p_id: string; p_name: string | null; p_issuer: string | null; p_issued_on: string | null; p_expires_on: string | null };
        Returns: string;
      };
      competency_compliance_items: {
        Args: { p_org: string; p_within_days?: number };
        Returns: {
          membership_id: string; qualification_type_id: string; qualification_name: string;
          status: "valid" | "expiring" | "expired" | "missing"; certificate_id: string | null; expires_on: string | null;
        }[];
      };
      competency_compliance: {
        Args: { p_org: string; p_within_days?: number };
        Returns: {
          membership_id: string; required: number; valid: number; expiring: number; expired: number;
          missing: number; compliant: boolean;
        }[];
      };
      todays_checklists: {
        Args: { p_organisation_id: string };
        Returns: {
          template_id: string; template_name: string; category: string; location_id: string;
          location_name: string; due_time: string | null; run_id: string | null;
          run_status: string | null; is_overdue: boolean; version_id: string;
        }[];
      };
      save_checklist_template: {
        Args: {
          p_organisation_id: string; p_template_id: string | null; p_location_id: string | null;
          p_name: string; p_description: string | null; p_category: string; p_frequency: string;
          p_weekdays: number[]; p_due_time: string | null; p_items: Json;
          p_department_id?: string | null;
          p_seen?: string | null;
        };
        Returns: string;
      };
      sop_save_draft: {
        Args: {
          p_org: string; p_version: string; p_seen: string | null; p_title: string; p_category: string | null;
          p_body: string; p_change_summary: string | null; p_requires_acknowledgement: boolean;
          p_target_roles: string[]; p_target_locations: string[]; p_submit?: boolean;
        };
        Returns: string;
      };
      sop_transition: {
        Args: { p_version_id: string; p_action: string; p_comment?: string | null };
        Returns: string;
      };
      am_platform_admin: { Args: Record<string, never>; Returns: boolean };
      my_sign_in_is_shared: { Args: Record<string, never>; Returns: boolean };
      my_two_step_pending: { Args: Record<string, never>; Returns: boolean };
      console_two_step: { Args: Record<string, never>; Returns: string | null };
      can_create_organisation: { Args: Record<string, never>; Returns: boolean };
      demo_link: { Args: { p_token: string }; Returns: Json };
      demo_open_sample: { Args: { p_token: string }; Returns: Json };
      demo_make_account: { Args: { p_token: string; p_name: string; p_password: string }; Returns: string };
      demo_claim: { Args: { p_token: string }; Returns: string | null };
      my_demo_to_set_up: { Args: Record<string, never>; Returns: Json };
      my_ended_demo: { Args: { p_slug: string | null }; Returns: Json };
      admin_demos: { Args: Record<string, never>; Returns: Json };
      admin_create_demo: {
        Args: { p_id: string; p_kind: string; p_business: string; p_contact: string; p_email: string; p_modules: string[]; p_last_day: string; p_request: string | null };
        Returns: string;
      };
      admin_demo_new_link: { Args: { p_demo: string }; Returns: string };
      admin_demo_set_end: { Args: { p_demo: string; p_last_day: string }; Returns: undefined };
      admin_demo_keep: { Args: { p_demo: string }; Returns: undefined };
      admin_demo_end: { Args: { p_demo: string }; Returns: undefined };
      admin_demo_set_modules: { Args: { p_demo: string; p_modules: string[] }; Returns: undefined };
      admin_demo_retry: { Args: { p_demo: string }; Returns: undefined };
      admin_demo_bought: { Args: { p_demo: string }; Returns: string };
      admin_demo_delete: { Args: { p_demo: string; p_confirm: string }; Returns: undefined };
      report_operations: {
        Args: { p_organisation_id: string; p_from: string; p_to: string; p_location_id?: string | null };
        Returns: Json;
      };
      report_labour: {
        Args: { p_org: string; p_from: string; p_to: string; p_location?: string | null };
        Returns: Json;
      };
      report_food_safety: {
        Args: { p_org: string; p_from: string; p_to: string; p_location?: string | null };
        Returns: Json;
      };
      dashboard_checks_week: {
        Args: { p_org: string; p_location: string | null; p_from: string; p_to: string };
        Returns: { day: string; category: string; due: number; completed: number; on_time: number }[];
      };
      workspace_context: { Args: { p_slug: string }; Returns: Json };
      clock_status: { Args: { p_org: string; p_location: string }; Returns: Json };
      my_suspended_workspace: { Args: { p_slug: string }; Returns: Json };
      my_property_limits: {
        Args: { p_org: string };
        Returns: {
          location_id: string; whole_property: boolean; whole_business: boolean; stock: boolean;
          maintenance: boolean; refusals: boolean; licences: boolean; rota_property: boolean;
          events: boolean; housekeeping: boolean; spa: boolean;
        }[];
      };
      my_kitchen_board_locations: {
        Args: { p_org: string };
        Returns: { location_id: string; prep: boolean; eighty_six: boolean }[];
      };
      my_department_kind_locations: {
        Args: { p_org: string; p_kinds: string[] };
        Returns: { kind: string; location_id: string; department_absent: boolean }[];
      };
      admin_overview: { Args: Record<string, never>; Returns: Json };
      admin_business: { Args: { p_org: string }; Returns: Json };
      admin_businesses: {
        Args: Record<string, never>;
        Returns: {
          id: string; name: string; slug: string; created_at: string; owner_email: string | null;
          is_demo: boolean; demo_expires_at: string | null; suspended_at: string | null;
          suspended_reason: string | null; archived_at: string | null; properties: number;
          members: number; modules: string[]; last_activity: string | null;
        }[];
      };
      admin_set_suspension: { Args: { p_org: string; p_suspend: boolean; p_reason: string | null }; Returns: undefined };
      admin_grant_module: {
        Args: { p_org: string; p_module: string; p_valid_from_date: string | null; p_valid_to_date: string | null; p_note: string | null };
        Returns: string;
      };
      admin_grant_plan: {
        Args: { p_org: string; p_plan: string; p_valid_from_date: string | null; p_valid_to_date: string | null; p_note: string | null };
        Returns: string;
      };
      admin_end_grant: { Args: { p_grant: string }; Returns: undefined };
      admin_save_plan: { Args: { p_plan: string; p_name: string; p_modules: string[] }; Returns: number };
      set_department_modules: { Args: { p_org: string; p_department: string; p_modules: string[] }; Returns: undefined };
      set_departments_modules: {
        Args: { p_org: string; p_departments: string[]; p_modules: string[] };
        Returns: number;
      };
      admin_set_demo: { Args: { p_org: string; p_action: string }; Returns: undefined };
      backup_device_missing: { Args: { p_org: string }; Returns: boolean };
      health: { Args: Record<string, never>; Returns: boolean };
      admin_faults: {
        Args: Record<string, never>;
        Returns: {
          kind: "page" | "route" | "action" | "proxy" | "part"; route: string; digest: string; release: string;
          seen: number; days: number; first_at: string; last_at: string;
        }[];
      };
      admin_activity: {
        Args: { p_limit: number };
        Returns: { action: string; organisation_name: string | null; detail: Json; admin_email: string | null; occurred_at: string }[];
      };
      admin_log_access: { Args: { p_action: string; p_email: string }; Returns: undefined };
      clock_resolve_qr: { Args: { p_code: string }; Returns: Json };
      clock_action: {
        Args: {
          p_org: string; p_location: string; p_action: string; p_code: string;
          p_lat: number | null; p_lng: number | null; p_accuracy: number | null;
        };
        Returns: Json;
      };
      my_clock_pin: { Args: { p_org: string }; Returns: string };
      reveal_clock_pin: { Args: { p_membership: string }; Returns: string };
      issue_clock_pin: { Args: { p_membership: string }; Returns: string };
      kiosk_identify: { Args: { p_token: string; p_pin: string }; Returns: Json };
      rotate_clock_qr: { Args: { p_location: string }; Returns: string };
      create_kiosk_link: { Args: { p_location: string }; Returns: string };
      kiosk_info: { Args: { p_token: string }; Returns: Json };
      request_leave: {
        Args: {
          p_org: string; p_type: string; p_from: string; p_to: string;
          p_start_time?: string | null; p_end_time?: string | null; p_note?: string | null;
        };
        Returns: string;
      };
      request_unavailability: {
        Args: {
          p_org: string; p_weekday: number | null; p_from: string | null; p_to: string | null;
          p_start_time?: string | null; p_end_time?: string | null; p_note?: string | null;
        };
        Returns: string;
      };
      withdraw_request: { Args: { p_kind: "leave" | "unavailability"; p_id: string }; Returns: string };
      decide_request: {
        Args: {
          p_kind: "leave" | "unavailability"; p_id: string; p_approve: boolean;
          p_note?: string | null; p_internal_note?: string | null;
        };
        Returns: undefined;
      };
      leave_shifts_elsewhere: {
        Args: { p_ids: string[] };
        Returns: { request_id: string; shifts: number }[];
      };
      decide_leave_with_shifts: {
        Args: { p_id: string; p_note: string | null; p_internal_note: string | null; p_overlap: "keep" | "vacate" };
        Returns: Json;
      };
      request_clarification: {
        Args: {
          p_kind: "leave" | "unavailability";
          p_id: string;
          p_note: string;
          p_internal_note?: string | null;
        };
        Returns: undefined;
      };
      cancel_leave: {
        Args: { p_id: string };
        Returns: undefined;
      };
      leave_record_warnings: {
        Args: {
          p_org: string;
          p_membership: string;
          p_from: string;
          p_to: string;
          p_start_time?: string | null;
          p_end_time?: string | null;
        };
        Returns: Json;
      };
      leave_request_history_export: {
        Args: { p_org: string; p_membership: string };
        Returns: {
          request_kind: "leave" | "unavailability";
          request_id: string;
          leave_type: string | null;
          starts_on: string | null;
          ends_on: string | null;
          weekday: number | null;
          start_time: string | null;
          end_time: string | null;
          status: string;
          note: string | null;
          decision_note: string | null;
          internal_note: string | null;
          requested_at: string;
          event: string | null;
          event_at: string | null;
          event_by: string | null;
          event_note: string | null;
          event_internal: boolean | null;
        }[];
      };
      respond_clarification: {
        Args: { p_kind: "leave" | "unavailability"; p_id: string; p_note: string };
        Returns: undefined;
      };
      record_leave: {
        Args: {
          p_org: string; p_membership: string; p_type: string; p_from: string; p_to: string;
          p_hours?: number | null; p_note?: string | null; p_start_time?: string | null;
          p_end_time?: string | null; p_department?: string | null; p_pending?: boolean;
        };
        Returns: string;
      };
      record_leave_with_shifts: {
        Args: {
          p_org: string; p_membership: string; p_type: string; p_from: string; p_to: string;
          p_hours: number | null; p_note: string | null; p_start_time: string | null;
          p_end_time: string | null; p_department: string | null; p_pending: boolean;
          p_overlap: "keep" | "vacate" | "delete";
        };
        Returns: Json;
      };
      hr_get_personal: { Args: { p_membership: string }; Returns: Json };
      hr_accident: { Args: { p_id: string }; Returns: Json };
      hr_accident_prompts: { Args: { p: Json }; Returns: string[] };
      hr_accidents_list: { Args: { p_org: string }; Returns: Json };
      hr_add_document: {
        Args: {
          p_membership: string;
          p_kind: string;
          p_title: string;
          p_path: string;
          p_check_again_on: string | null;
          p_checked_on?: string | null;
          p_check_method?: string | null;
          p_checked_by?: string | null;
        };
        Returns: string;
      };
      hr_documents_overview: { Args: { p_org: string }; Returns: Json };
      hr_setup: { Args: { p_org: string }; Returns: Json };
      hr_save_setup: { Args: { p_org: string; p_seen: number; p_payload: Json }; Returns: Json };
      hr_ask_second_off: {
        Args: { p_org: string; p_alone?: boolean; p_what?: string };
        Returns: string;
      };
      hr_answer_second_off: { Args: { p_id: string; p_answer: string }; Returns: undefined };
      hr_hold_records: { Args: { p_membership: string; p_reason: string }; Returns: string };
      hr_release_hold: { Args: { p_id: string }; Returns: undefined };
      hr_holds_list: { Args: { p_org: string }; Returns: Json };
      hr_save_letter: {
        Args: {
          p_id: string | null;
          p_membership: string;
          p_kind: string;
          p_content: Json;
          p_seen: string | null;
          p_replaces?: string | null;
        };
        Returns: string;
      };
      hr_delete_draft: { Args: { p_id: string }; Returns: undefined };
      hr_letter: { Args: { p_id: string }; Returns: Json };
      hr_send_letter: { Args: { p_id: string; p_seen_fingerprint: string }; Returns: Json };
      hr_take_back_letter: { Args: { p_id: string }; Returns: undefined };
      hr_letters_list: { Args: { p_org: string }; Returns: Json };
      hr_unsigned: { Args: { p_org: string }; Returns: Json };
      hr_my_letters: { Args: { p_org: string }; Returns: Json };
      hr_my_letter: { Args: { p_id: string }; Returns: Json };
      hr_sign_letter: {
        Args: { p_id: string; p_seen_fingerprint: string; p_name: string };
        Returns: Json;
      };
      hr_refuse_letter: { Args: { p_id: string }; Returns: undefined };
      hr_letter_say: { Args: { p_id: string; p_text: string }; Returns: undefined };
      hr_save_letter_template: {
        Args: { p_org: string; p_name: string; p_kind: string; p_content: Json };
        Returns: undefined;
      };
      hr_letter_templates: { Args: { p_org: string }; Returns: Json };
      hr_add_goal: {
        Args: {
          p_org: string;
          p_level: string;
          p_membership: string | null;
          p_location: string | null;
          p_department: string | null;
          p_title: string;
          p_due: string | null;
          p_supports?: string | null;
        };
        Returns: string;
      };
      hr_update_goal: {
        Args: {
          p_goal: string;
          p_state: string | null;
          p_due: string | null;
          p_words: string | null;
        };
        Returns: undefined;
      };
      hr_plan_meeting: {
        Args: { p_membership: string; p_kind: string; p_at: string };
        Returns: string;
      };
      hr_move_meeting: { Args: { p_meeting: string; p_at: string | null }; Returns: undefined };
      hr_write_up: {
        Args: {
          p_membership: string;
          p_meeting: string | null;
          p_kind: string;
          p_held_on: string;
          p_words: string;
        };
        Returns: string;
      };
      hr_start_improvement: {
        Args: {
          p_membership: string;
          p_words: string;
          p_goals: string[];
          p_help: string;
          p_ends_on: string;
        };
        Returns: string;
      };
      hr_change_improvement: {
        Args: { p_meeting: string; p_ends_on: string; p_words: string };
        Returns: undefined;
      };
      hr_meeting_say: { Args: { p_meeting: string; p_words: string }; Returns: undefined };
      hr_say_feedback: { Args: { p_membership: string; p_words: string }; Returns: undefined };
      hr_take_back: { Args: { p_kind: string; p_id: string }; Returns: undefined };
      hr_growing: { Args: { p_membership: string }; Returns: Json };
      hr_send_survey: { Args: { p_org: string; p_payload: Json; p_client_id: string }; Returns: string };
      hr_survey: { Args: { p_survey: string }; Returns: Json };
      hr_survey_answer: { Args: { p_survey: string; p_answers: Json }; Returns: Json };
      hr_surveys: { Args: { p_org: string }; Returns: Json };
      hr_survey_results: { Args: { p_survey: string }; Returns: Json };
      hr_end_survey: { Args: { p_survey: string }; Returns: undefined };
      hr_take_back_survey: { Args: { p_survey: string }; Returns: undefined };
      hr_listening: { Args: { p_org: string }; Returns: Json };
      hr_save_listening: { Args: { p_org: string; p_parts: Json }; Returns: undefined };
      hr_listening_mine: { Args: { p_org: string }; Returns: Json };
      hr_changes: { Args: { p_org: string }; Returns: Json };
      hr_changes_plan: { Args: { p_change: string }; Returns: Json };
      hr_changes_on: { Args: { p_org: string }; Returns: boolean };
      hr_changes_open: { Args: { p_org: string; p_payload: Json }; Returns: string };
      hr_changes_save: { Args: { p_change: string; p_seen: number; p_payload: Json }; Returns: undefined };
      hr_changes_state: { Args: { p_change: string; p_state: string }; Returns: undefined };
      hr_changes_save_step: { Args: { p_change: string; p_step: string | null; p_payload: Json }; Returns: string };
      hr_changes_remove_step: { Args: { p_change: string; p_step: string }; Returns: undefined };
      hr_changes_add_person: { Args: { p_change: string; p_payload: Json }; Returns: undefined };
      hr_changes_remove_person: { Args: { p_change: string; p_person: string }; Returns: undefined };
      hr_changes_add_handler: { Args: { p_change: string; p_user: string }; Returns: undefined };
      hr_changes_remove_handler: { Args: { p_change: string; p_user: string }; Returns: undefined };
      hr_changes_add_note: { Args: { p_change: string; p_text: string }; Returns: undefined };
      hr_changes_hold: { Args: { p_change: string; p_reason: string }; Returns: undefined };
      hr_plan: { Args: { p_org: string }; Returns: Json };
      hr_plan_cost: { Args: { p_org: string }; Returns: Json };
      hr_add_hr_goal: { Args: { p_org: string; p_title: string; p_due: string | null }; Returns: string };
      hr_headcount: { Args: { p_org: string; p_year?: string }; Returns: Json };
      hr_save_headcount: {
        Args: {
          p_org: string;
          p_location: string;
          p_position: string;
          p_month: string;
          p_places: number | null;
          p_hours: number | null;
          p_pay_type: string | null;
          p_department: string | null;
          p_seen: string | null;
        };
        Returns: undefined;
      };
      hr_headcount_to_budget: {
        Args: { p_org: string; p_budget: string; p_accept?: boolean; p_seen?: string | null };
        Returns: Json;
      };
      hr_send_thanks: {
        Args: { p_org: string; p_to: string; p_words: string; p_client_id: string };
        Returns: undefined;
      };
      hr_thanks: { Args: { p_org: string }; Returns: Json };
      hr_change_thanks: { Args: { p_id: string; p_do: string }; Returns: undefined };
      hr_post_activity: { Args: { p_org: string; p_payload: Json; p_client_id: string }; Returns: undefined };
      hr_activities: { Args: { p_org: string }; Returns: Json };
      hr_join_activity: { Args: { p_id: string; p_in: boolean }; Returns: undefined };
      hr_cancel_activity: { Args: { p_id: string }; Returns: undefined };
      hr_well_being: { Args: { p_org: string }; Returns: Json };
      hr_ask: { Args: { p_org: string; p_words: string; p_client_id: string }; Returns: undefined };
      hr_my_questions: { Args: { p_org: string }; Returns: Json };
      hr_questions: { Args: { p_org: string }; Returns: Json };
      hr_question: { Args: { p_id: string }; Returns: Json };
      hr_question_say: { Args: { p_id: string; p_words: string }; Returns: undefined };
      hr_delete_question: { Args: { p_id: string }; Returns: undefined };
      briefing_reply: {
        Args: { p_briefing: string; p_person: string | null; p_words: string };
        Returns: undefined;
      };
      briefing_replies: { Args: { p_briefing: string }; Returns: Json };
      hr_growing_list: { Args: { p_org: string }; Returns: Json };
      hr_paths: { Args: { p_org: string }; Returns: Json };
      hr_save_position: {
        Args: { p_org: string; p_position: string; p_skills: Json; p_next: string[] };
        Returns: undefined;
      };
      hr_save_wish: {
        Args: { p_membership: string; p_position: string | null };
        Returns: undefined;
      };
      hr_add_step: {
        Args: {
          p_membership: string;
          p_title: string;
          p_by: string | null;
          p_skill: string | null;
        };
        Returns: string;
      };
      hr_change_step: { Args: { p_step: string; p_what: string }; Returns: undefined };
      hr_successors: { Args: { p_org: string }; Returns: Json };
      hr_save_successor: {
        Args: {
          p_org: string;
          p_id: string | null;
          p_position: string | null;
          p_location: string | null;
          p_membership: string | null;
          p_note: string | null;
        };
        Returns: string;
      };
      hr_remove_successor: { Args: { p_id: string }; Returns: undefined };
      hr_partner_allow: { Args: { p_org: string; p_kind: string; p_connection: string | null; p_dir: string | null; p_key: string | null; p_allowed: boolean }; Returns: undefined };
      hr_partner_bring_in: { Args: { p_org: string; p_kind: string; p_business: string; p_batch: string | null; p_rows: Json }; Returns: Json };
      hr_partner_decide: { Args: { p_ids: string[]; p_accept: boolean; p_benefit?: string | null }; Returns: Json };
      hr_partner_disconnect: { Args: { p_connection: string }; Returns: undefined };
      hr_partner_file: { Args: { p_org: string; p_kind: string; p_source: string; p_again?: boolean }; Returns: Json };
      hr_partner_history: { Args: { p_org: string }; Returns: Json };
      hr_partner_inbox: { Args: { p_org: string }; Returns: Json };
      hr_partner_send: { Args: { p_connection: string; p_source: string | null; p_again?: boolean }; Returns: string };
      hr_partner_send_again: { Args: { p_batch: string }; Returns: number };
      hr_partner_sources: { Args: { p_org: string }; Returns: Json };
      hr_partners: { Args: { p_org: string }; Returns: Json };
      hr_benefits: { Args: { p_org: string }; Returns: Json };
      hr_my_benefits: { Args: { p_org: string }; Returns: Json };
      hr_save_benefit: { Args: { p_org: string; p_id: string | null; p_seen: string | null; p_payload: Json }; Returns: string };
      hr_set_benefit_member: { Args: { p_benefit: string; p_membership: string; p_payload: Json }; Returns: undefined };
      pay_answer_tip_request: { Args: { p_id: string }; Returns: Json };
      pay_ask: { Args: { p_membership: string; p_kind: string; p_pence: number; p_from: string; p_reason: string; p_pay_type?: string | null; p_client_id?: string }; Returns: string };
      pay_ask_tip_record: { Args: { p_org: string; p_from: string; p_to: string }; Returns: string };
      pay_bands: { Args: { p_org: string }; Returns: Json };
      pay_change_request: { Args: { p_id: string; p_seen: number; p_pence: number; p_from: string; p_reason: string }; Returns: undefined };
      pay_decide: { Args: { p_id: string; p_seen: number; p_decision: string; p_note?: string | null }; Returns: undefined };
      pay_extras_waiting: { Args: { p_org: string; p_to: string; p_location?: string | null }; Returns: Json };
      pay_file_layout: { Args: { p_org: string }; Returns: Json };
      pay_file_overlap: { Args: { p_org: string; p_from: string; p_to: string; p_location?: string | null }; Returns: boolean };
      pay_make_run: { Args: { p_org: string; p_from: string; p_to: string; p_location: string | null; p_seen: string | null; p_sure?: boolean }; Returns: string };
      pay_my_bonuses: { Args: { p_org: string }; Returns: Json };
      pay_my_tips: { Args: { p_org: string }; Returns: Json };
      pay_remove_band: { Args: { p_id: string }; Returns: undefined };
      pay_requests: { Args: { p_org: string }; Returns: Json };
      pay_run: { Args: { p_id: string }; Returns: Json };
      pay_run_file: { Args: { p_id: string }; Returns: Json };
      pay_runs: { Args: { p_org: string }; Returns: Json };
      pay_save_band: { Args: { p_org: string; p_position: string; p_location: string | null; p_pay_type: string; p_min_pence: number; p_max_pence: number; p_from: string }; Returns: string };
      pay_save_file_layout: { Args: { p_org: string; p_seen: string | null; p_columns: Json }; Returns: undefined };
      pay_save_market: { Args: { p_org: string; p_position: string; p_pay_type: string; p_pence: number | null; p_source: string | null; p_seen_on: string | null }; Returns: undefined };
      pay_save_tip_points: { Args: { p_org: string; p_points: Json }; Returns: undefined };
      pay_save_tip_policy: { Args: { p_org: string; p_title: string; p_document: string | null; p_consulted_from: string; p_consulted_to: string; p_summary: string; p_starts_on: string; p_review_by: string }; Returns: string };
      pay_second_person: { Args: { p_org: string }; Returns: boolean };
      pay_take_back_run: { Args: { p_id: string; p_not_paid: boolean }; Returns: undefined };
      pay_tips: { Args: { p_org: string }; Returns: Json };
      pay_tips_drop: { Args: { p_id: string }; Returns: undefined };
      pay_tips_paid: { Args: { p_id: string; p_on: string }; Returns: undefined };
      pay_tips_period: { Args: { p_id: string }; Returns: Json };
      pay_tips_reopen: { Args: { p_id: string; p_seen: number; p_reason: string }; Returns: undefined };
      pay_tips_save: { Args: { p_id: string; p_seen: number; p_payload: Json; p_confirm?: boolean }; Returns: Json };
      pay_tips_start: { Args: { p_org: string; p_location: string; p_month: string; p_pence: number }; Returns: string };
      pay_withdraw: { Args: { p_id: string; p_seen: number }; Returns: undefined };
      pay_write_tip_request: { Args: { p_membership: string; p_from: string; p_to: string; p_asked_on: string }; Returns: string };
      hr_save_union_details: {
        Args: {
          p_org: string;
          p_seen: number;
          p_employer: string;
          p_unions: Json;
          p_access: Json;
          p_changed_on?: string | null;
        };
        Returns: undefined;
      };
      hr_give_statement: {
        Args: { p_org: string; p_members: string[]; p_how: string; p_on?: string | null };
        Returns: number;
      };
      hr_statement_list: { Args: { p_org: string }; Returns: Json };
      hr_my_statement: { Args: { p_org: string }; Returns: Json };
      sop_add_starters: {
        Args: { p_org: string; p_category: string; p_items: Json };
        Returns: number;
      };
      hr_case: { Args: { p_case: string }; Returns: Json };
      hr_case_add_file: { Args: { p_case: string; p_title: string; p_path: string }; Returns: string };
      hr_case_add_handler: { Args: { p_case: string; p_user: string; p_does: string }; Returns: undefined };
      hr_case_add_note: { Args: { p_case: string; p_text: string }; Returns: undefined };
      hr_case_add_person: { Args: { p_case: string; p_payload: Json }; Returns: undefined };
      hr_case_hold: { Args: { p_case: string; p_reason: string }; Returns: undefined };
      hr_case_message: { Args: { p_case: string; p_text: string }; Returns: undefined };
      hr_case_open: { Args: { p_org: string; p_payload: Json }; Returns: string };
      // Hiring (20270117050100 to 0500)
      hr_add_applicant: { Args: { p_vacancy: string; p_payload: Json }; Returns: string };
      hr_applicant: { Args: { p_id: string }; Returns: Json };
      hr_applicant_works_here: { Args: { p_id: string; p_membership: string; p_same: boolean }; Returns: undefined };
      hr_applicants_board: { Args: { p_org: string }; Returns: Json };
      hr_ask_vacancy: { Args: { p_org: string; p_id: string | null; p_seen: number | null; p_payload: Json }; Returns: string };
      hr_check_starter_paper: { Args: { p_id: string; p_ok: boolean; p_title?: string | null; p_checked_on?: string | null; p_method?: string | null; p_again_on?: string | null }; Returns: undefined };
      hr_decide_offer: { Args: { p_id: string; p_seen: number; p_approve: boolean; p_note?: string | null }; Returns: undefined };
      hr_decide_vacancy: { Args: { p_id: string; p_seen: number; p_approve: boolean; p_note?: string | null }; Returns: undefined };
      hr_delete_applicant: { Args: { p_id: string }; Returns: undefined };
      hr_give_scores: { Args: { p_interview: string; p_questions: Json; p_answers: Json; p_note?: string | null }; Returns: undefined };
      hr_hire: { Args: { p_id: string; p_seen: number; p_email: string; p_role: string | null; p_token_hash: string; p_contract: Json | null; p_again?: boolean }; Returns: string };
      hr_hire_choices: { Args: { p_id: string }; Returns: Json };
      hr_hiring_results: { Args: { p_org: string }; Returns: Json };
      hr_hold_applicant: { Args: { p_id: string; p_reason: string }; Returns: undefined };
      hr_job_page: { Args: { p_org: string }; Returns: Json };
      hr_make_offer: { Args: { p_id: string; p_seen: number; p_pay_pence: number; p_pay_per: string; p_starts_on: string }; Returns: undefined };
      hr_move_applicant: { Args: { p_id: string; p_seen: number; p_stage: string; p_reason?: string | null }; Returns: undefined };
      hr_my_interview: { Args: { p_id: string }; Returns: Json };
      hr_my_interviews: { Args: { p_org: string }; Returns: Json };
      hr_my_starter: { Args: { p_org: string }; Returns: Json };
      hr_note_applicant: { Args: { p_id: string; p_text: string }; Returns: undefined };
      hr_open_applicant_file: { Args: { p_application: string }; Returns: string };
      hr_open_starter_paper: { Args: { p_id: string }; Returns: string };
      hr_save_interview: { Args: { p_applicant: string; p_id: string | null; p_seen: number | null; p_payload: Json }; Returns: string };
      hr_save_job_page: { Args: { p_org: string; p_seen: number; p_payload: Json }; Returns: Json };
      hr_starter: { Args: { p_membership: string }; Returns: Json };
      hr_starter_paper_sent: { Args: { p_id: string }; Returns: undefined };
      hr_starter_paper_start: { Args: { p_org: string; p_ext: string }; Returns: Json };
      hr_take_back_offer: { Args: { p_id: string; p_seen: number }; Returns: undefined };
      hr_vacancies_list: { Args: { p_org: string }; Returns: Json };
      hr_vacancy_switch: { Args: { p_id: string; p_seen: number; p_what: string }; Returns: undefined };
      job_public_apply: { Args: { p_slug: string; p_vacancy: string; p_payload: Json; p_challenge: string; p_signature: string; p_solution: string }; Returns: Json };
      job_public_page: { Args: { p_slug: string }; Returns: Json | null };
      job_public_status: { Args: { p_token: string; p_do?: string | null }; Returns: Json | null };
      hr_case_open_file: { Args: { p_file: string }; Returns: string };
      hr_case_remove_file: { Args: { p_file: string }; Returns: undefined };
      hr_case_remove_handler: { Args: { p_case: string; p_user: string }; Returns: undefined };
      hr_case_remove_person: { Args: { p_case: string; p_person: string }; Returns: undefined };
      hr_case_remove_step: { Args: { p_case: string; p_step: string }; Returns: undefined };
      hr_case_save_step: { Args: { p_case: string; p_step: string | null; p_payload: Json }; Returns: string };
      hr_case_update: { Args: { p_case: string; p_payload: Json }; Returns: undefined };
      hr_cases_list: { Args: { p_org: string }; Returns: Json };
      hr_documents_list: { Args: { p_membership: string }; Returns: Json };
      hr_my_accidents: { Args: { p_org: string }; Returns: Json };
      hr_my_pages: { Args: { p_org: string }; Returns: Json };
      hr_my_reports: { Args: { p_org: string }; Returns: Json };
      hr_open_document: { Args: { p_document: string }; Returns: string };
      hr_remove_document: { Args: { p_document: string }; Returns: string };
      hr_report_accident: { Args: { p_org: string; p_issue: Json; p_payload: Json }; Returns: string };
      hr_report_by_code: { Args: { p_org: string; p_code: string }; Returns: Json };
      hr_report_choose_reader: { Args: { p_org: string; p_report: string | null; p_code: string | null; p_reader: string }; Returns: Json };
      hr_report_reply: { Args: { p_org: string; p_report: string | null; p_code: string | null; p_text: string }; Returns: Json };
      hr_reveal_ni: { Args: { p_membership: string }; Returns: string | null };
      hr_save_accident: { Args: { p_id: string; p_seen: number; p_payload: Json }; Returns: number };
      hr_speak_up: { Args: { p_org: string; p_payload: Json; p_client_id: string }; Returns: Json };
      hr_speak_up_readers: { Args: { p_org: string; p_about: string[] | null; p_location: string | null }; Returns: Json };
      hr_save_personal: {
        Args: { p_membership: string; p_details: Json; p_ni?: string | null };
        Returns: undefined;
      };
      pay_history: {
        Args: { p_membership: string };
        Returns: {
          id: string;
          pay_type: string;
          amount_pence: number;
          effective_from: string;
          note: string | null;
          created_at: string;
        }[];
      };
      pay_current: {
        Args: { p_org: string };
        Returns: { membership_id: string; pay_type: string; amount_pence: number; effective_from: string }[];
      };
      pay_rate_minimum: {
        Args: { p_membership: string; p_amount_pence: number; p_effective_from: string };
        Returns: Json;
      };
      pay_set_rate: {
        Args: {
          p_membership: string;
          p_pay_type: string;
          p_amount_pence: number;
          p_effective_from: string;
          p_note?: string | null;
        };
        Returns: string;
      };
      payroll_export: {
        Args: { p_org: string; p_from: string; p_to: string; p_location?: string | null };
        Returns: {
          membership_id: string;
          full_name: string;
          payroll_id: string | null;
          pay_type: string | null;
          paid_minutes: number;
          unapproved_entries: number;
          rate_pence: number | null;
          gross_pence: number;
          rota_minutes: number;
          contracted_hours: number | null;
          leave_minutes: number;
          leave_pence: number;
          training_minutes: number;
          training_pence: number;
          holiday_basis: "fixed" | "irregular" | "agency";
          rolled_up_pence: number;
          sick_days: number;
          ssp_days: number;
          ssp_estimate_pence: number | null;
          ssp_notes: string[] | null;
          salary_period_pence: number;
          holiday_rate_pence: number | null;
          holiday_weeks: number | null;
          holiday_pence: number;
        }[];
      };
      leave_entitlement_facts: {
        Args: { p_org: string; p_memberships: string[] };
        Returns: { membership_id: string; facts: Json }[];
      };
      report_sick: {
        Args: { p_org: string };
        Returns: string;
      };
      set_my_shift_reminders: {
        Args: { p_org: string; p_on: boolean };
        Returns: boolean;
      };
      set_my_notification_settings: {
        Args: { p_org: string; p_push_off: string[]; p_quiet_from: string | null; p_quiet_to: string | null };
        Returns: undefined;
      };
      setup_progress: { Args: { p_org: string }; Returns: Json };
      set_sick_return: {
        Args: { p_id: string; p_back_on: string };
        Returns: undefined;
      };
      absence_report: {
        Args: { p_org: string; p_from: string; p_to: string };
        Returns: {
          membership_id: string;
          full_name: string;
          leave_type_id: string;
          type_name: string;
          system_key: string | null;
          occurrences: number;
          days: number;
        }[];
      };
      payroll_checks: {
        Args: { p_org: string; p_from: string; p_to: string; p_location?: string | null };
        Returns: {
          severity: "block" | "warn";
          check_key: string;
          membership_id: string;
          full_name: string;
          work_date: string | null;
          detail: number | null;
        }[];
      };
      takings_save: {
        Args: {
          p_org: string; p_location: string; p_day: string; p_stream: string;
          p_net_pence: number | null; p_covers: number | null; p_note: string | null;
        };
        Returns: undefined;
      };
      sales_daily: {
        Args: { p_org: string; p_from: string; p_to: string };
        Returns: {
          location_id: string; day: string; stream: string; net_pence: number;
          covers: number | null; transactions: number | null; sources: string[]; typed_ignored: boolean;
        }[];
      };
      rota_hours_by_person: {
        Args: { p_organisation_id: string; p_location_id: string | null; p_weeks?: number };
        Returns: { membership_id: string; weeks_with_shifts: number; total_hours: number; average_weekly_hours: number }[];
      };
      sickness_cost: {
        Args: { p_org: string; p_from: string; p_to: string };
        Returns: {
          month_start: string; location_id: string | null; people: number; sick_days: number;
          ssp_days: number; ssp_pence: number; ssp_unknown: number; covered_shifts: number;
          cover_minutes: number; cover_pence: number; cover_uncosted: number; uncovered_shifts: number;
        }[];
      };
      performance_summary: {
        Args: { p_org: string; p_from: string; p_to: string };
        Returns: {
          location_id: string; takings_pence: number | null; labour_pence: number | null;
          labour_uncosted: number | null; sick_days: number | null; sickness_pence: number | null;
          waste_pence: number | null; waste_uncosted: number | null; waste_top: Json | null;
          complaints: number | null; checks_due: number | null; checks_missed: number | null;
          recovery_pence: number | null;
        }[];
      };
      guest_recovery_save: {
        Args: {
          p_incident: string; p_area: string; p_cause: string; p_recovery: string[];
          p_cost_pence: number; p_outcome: string;
        };
        Returns: undefined;
      };
      guest_feedback_summary: { Args: { p_org: string; p_from: string; p_to: string }; Returns: Json };
      integration_write_sales: { Args: { p_run: string; p_rows: Json }; Returns: number };
      search_workspace: {
        Args: { p_org: string; p_q: string };
        Returns: { kind: string; id: string; title: string; detail: string | null }[];
      };
      rota_young_workers: {
        Args: { p_org: string; p_from: string; p_to: string };
        Returns: { membership_id: string; band: "u16" | "u18"; from_date: string; to_date: string }[];
      };
      rota_covers: {
        Args: { p_org: string; p_location: string; p_from: string; p_to: string };
        Returns: { day: string; covers: number }[];
      };
      rota_overridden_checks: {
        Args: { p_org: string; p_location: string; p_from: string; p_to: string };
        Returns: {
          rule: string; shift_id: string | null; membership_id: string | null; shift_date: string;
        }[];
      };
      rota_publication_versions: {
        Args: { p_org: string; p_location: string; p_week: string };
        Returns: {
          id: string; published_at: string; published_by: string | null;
          new_count: number | null; changed_count: number | null; cancelled_count: number | null;
          snapshot: Json; whole_property: boolean;
        }[];
      };
      labour_cost_actual: {
        Args: { p_org: string; p_location: string; p_from: string; p_to: string };
        Returns: {
          work_date: string; cost_pence: number; costed_entries: number; uncosted_entries: number;
          training_pence: number;
        }[];
      };
      add_time_for_shift: { Args: { p_shift: string; p_note?: string | null }; Returns: string };
      decide_availability: { Args: { p_ids: string[]; p_approve: boolean; p_note?: string | null }; Returns: number };
      attendance_summary: {
        Args: { p_location: string; p_from: string; p_to: string; p_grace?: number };
        Returns: {
          membership_id: string; full_name: string; shifts: number; late_count: number; late_minutes: number;
          early_count: number; no_shows: number; recorded_absences: number | null;
        }[];
      };
      overtime_summary: {
        Args: { p_location: string; p_from: string; p_to: string };
        Returns: { membership_id: string; full_name: string; week_start: string; worked_minutes: number; contracted_hours: number | null }[];
      };
      labour_cost_breakdown: {
        Args: { p_org: string; p_from: string; p_to: string };
        Returns: {
          location_id: string; department_id: string | null; worked_minutes: number; cost_pence: number;
          uncosted_entries: number; training_minutes: number; training_pence: number;
        }[];
      };
      pay_rate_changes: {
        Args: { p_org: string; p_from: string; p_to: string };
        Returns: {
          membership_id: string; full_name: string; pay_type: string; amount_pence: number;
          previous_pay_type: string | null; previous_pence: number | null; effective_from: string;
          recorded_at: string; note: string | null;
        }[];
      };
      team_leavers: {
        Args: { p_org: string; p_from: string; p_to: string };
        Returns: { left_at: string; full_name: string; joined_at: string | null }[];
      };
      labour_cost: {
        Args: { p_org: string; p_location: string; p_from: string; p_to: string };
        Returns: {
          work_date: string; cost_pence: number; costed_shifts: number; uncosted_shifts: number;
          training_pence: number; training_minutes: number;
        }[];
      };
      training_report: {
        Args: { p_org: string; p_from: string; p_to: string };
        Returns: {
          shift_id: string; membership_id: string; full_name: string; location_id: string;
          department_id: string | null; work_date: string; rota_minutes: number;
          worked_minutes: number | null; cost_pence: number | null;
        }[];
      };
      hours_without_rate: {
        Args: { p_membership: string };
        Returns: { days: number; first_day: string }[];
      };
      hr_access_log_list: {
        Args: { p_org: string; p_limit?: number };
        Returns: {
          created_at: string;
          actor_name: string;
          member_name: string;
          action: string;
          detail: Json;
        }[];
      };
      kiosk_clock: {
        Args: {
          p_token: string; p_pin: string; p_action: string;
          p_lat: number | null; p_lng: number | null; p_accuracy: number | null;
          p_no_photo_reason: string | null;
        };
        Returns: Json;
      };
      add_time_entry: {
        Args: {
          p_membership: string; p_location: string; p_in: string; p_out: string;
          p_break_minutes: number; p_note: string;
        };
        Returns: string;
      };
      publish_rota: {
        Args: { p_organisation_id: string; p_location_id: string; p_week_start: string };
        Returns: number;
      };
      publish_rota_week: {
        Args: { p_organisation_id: string; p_location_id: string; p_week_start: string };
        Returns: Json;
      };
      assign_open_shift: {
        Args: { p_org: string; p_shift: string; p_membership: string };
        Returns: boolean;
      };
      save_rota_template: {
        Args: { p_org: string; p_location: string; p_week: string; p_name: string };
        Returns: number;
      };
      reopen_timesheet_entry: { Args: { p_entry: string; p_reason: string }; Returns: string | null };
      timesheet_exports: {
        Args: { p_location: string; p_from: string; p_to: string };
        Returns: { entry_id: string; exported_at: string }[];
      };
      rota_timesheet_candidates: {
        Args: { p_location: string; p_week: string };
        Returns: {
          shift_id: string; membership_id: string; starts_at: string; ends_at: string;
          break_minutes: number; state: string;
        }[];
      };
      job_position_create: {
        Args: { p_org: string; p_name: string; p_department_kind?: string | null; p_template_key?: string | null };
        Returns: string;
      };
      job_position_update: {
        Args: { p_id: string; p_name: string; p_department_kind?: string | null; p_template_key?: string | null };
        Returns: undefined;
      };
      job_position_set_archived: {
        Args: { p_id: string; p_archived: boolean };
        Returns: undefined;
      };
      job_position_delete: {
        Args: { p_id: string };
        Returns: undefined;
      };
      role_save: {
        Args: {
          p_role: string;
          p_name: string;
          p_description: string;
          p_permissions?: string[];
        };
        Returns: undefined;
      };
      role_set_archived: {
        Args: { p_role: string; p_archived: boolean };
        Returns: undefined;
      };
      role_reassign_members: {
        Args: { p_from: string; p_to: string };
        Returns: number;
      };
      role_delete: {
        Args: { p_role: string };
        Returns: undefined;
      };
      save_my_preference: {
        Args: { p_org: string; p_surface: string; p_doc: Json; p_schema_version?: number };
        Returns: undefined;
      };
      assignment_set_job_position: {
        Args: { p_assignment: string; p_position: string | null };
        Returns: undefined;
      };
      create_timesheets_from_shifts: {
        Args: { p_location: string; p_week: string; p_shift_ids: string[] };
        Returns: number;
      };
      revert_rota_week: {
        Args: { p_organisation_id: string; p_location_id: string; p_week_start: string };
        Returns: Json;
      };
      apply_rota_changes: {
        Args: { p_org: string; p_ops: Json };
        Returns: Json;
      };
      operational_health: {
        Args: { p_org: string; p_location?: string | null };
        Returns: {
          area: string;
          due: number;
          done: number;
          score: number | null;
          prev_due: number;
          prev_done: number;
          prev_score: number | null;
        }[];
      };
      set_header_background: {
        Args: { p_org: string; p_background: string; p_photo_path?: string | null };
        Returns: string | null;
      };
      accept_legal_documents: {
        Args: { p_documents: string[]; p_version: string; p_organisation_id?: string | null };
        Returns: undefined;
      };
      save_push_subscription: {
        Args: { p_endpoint: string; p_p256dh: string; p_auth: string; p_user_agent?: string | null };
        Returns: undefined;
      };
      request_access: {
        Args: {
          p_business_name: string;
          p_contact_name: string;
          p_email: string;
          p_phone: string | null;
          p_message: string | null;
          p_challenge: string;
          p_signature: string;
          p_solution: string;
        };
        Returns: undefined;
      };
      access_challenge: { Args: Record<string, never>; Returns: Json };
      people_at_other_properties: {
        Args: { p_org: string; p_location: string; p_search?: string };
        Returns: { membership_id: string; full_name: string | null; job: string; properties: string[] }[];
      };
      rota_visitors_away: {
        Args: { p_org: string; p_from: string; p_to: string };
        Returns: {
          membership_id: string; kind: string; starts_on: string | null; ends_on: string | null;
          weekday: number | null; start_time: string | null; end_time: string | null;
        }[];
      };
      staff_emails: {
        Args: { p_org: string; p_memberships: string[] };
        Returns: { membership_id: string; email: string }[];
      };
      my_email: { Args: Record<string, never>; Returns: string | null };
      invitations_open_elsewhere: { Args: { p_org: string; p_emails: string[] }; Returns: string[] };
      staff_email_taken: { Args: { p_org: string; p_emails: string[] }; Returns: string[] };
      sop_acknowledgement_status: {
        Args: { p_version_id: string };
        Returns: { user_id: string; full_name: string | null; email: string | null; acknowledged_at: string | null }[];
      };
      accept_invitation: {
        Args: { p_token: string };
        Returns: string;
      };
      get_invitation: {
        Args: { p_token: string };
        Returns: {
          organisation_name: string;
          role_name: string;
          email: string;
          status: "valid" | "used" | "expired" | "withdrawn";
        }[];
      };
      create_organisation: {
        Args: {
          p_business_types?: string[];
          p_first_location_name?: string;
          p_name: string;
          p_slug: string;
        };
        Returns: Database["public"]["Tables"]["organisations"]["Row"];
        SetofOptions: {
          from: "*";
          to: "organisations";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type PublicSchema = Database["public"];

export type Tables<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"];
export type TablesInsert<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Update"];
