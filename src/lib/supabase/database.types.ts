// Generated from the Supabase schema. Regenerate with `pnpm db:types` (needs a
// Supabase access token) or via the Supabase dashboard/MCP. Do not edit by hand.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

/** Compact table type for Phase 3+ tables: exact rows, partial inserts/updates. */
type Tbl<R> = { Row: R; Insert: Partial<R>; Update: Partial<R>; Relationships: [] };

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
      departments: {
        Row: {
          archived_at: string | null;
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
          created_at: string;
          department_id: string | null;
          id: string;
          is_primary: boolean;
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
          is_primary?: boolean;
          job_title?: string | null;
          location_id?: string;
          membership_id?: string;
          organisation_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      invitations: {
        Row: {
          accepted_at: string | null;
          accepted_by: string | null;
          created_at: string;
          email: string;
          expires_at: string;
          id: string;
          invited_by: string | null;
          location_id: string | null;
          organisation_id: string;
          revoked_at: string | null;
          role_id: string;
        };
        Insert: {
          email: string;
          expires_at?: string;
          location_id?: string | null;
          organisation_id: string;
          role_id: string;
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
          archived_at: string | null;
          business_types: string[];
          country_code: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          dashboard_widgets: string[];
          id: string;
          locale: string;
          name: string;
          onboarding_completed_at: string | null;
          slug: string;
          timezone: string;
          updated_at: string;
        };
        Insert: {
          archived_at?: string | null;
          business_types?: string[];
          country_code?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          dashboard_widgets?: string[];
          id?: string;
          locale?: string;
          name: string;
          onboarding_completed_at?: string | null;
          slug: string;
          timezone?: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          business_types?: string[];
          country_code?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          dashboard_widgets?: string[];
          id?: string;
          locale?: string;
          name?: string;
          onboarding_completed_at?: string | null;
          slug?: string;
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
          external_ref: string | null;
          id: string;
          kind: string;
          limit_key: string | null;
          limit_value: number | null;
          module_key: string | null;
          organisation_id: string;
          package_key: string | null;
          source: string;
          updated_at: string;
          valid_from: string;
          valid_to: string | null;
        };
        Insert: {
          created_at?: string;
          external_ref?: string | null;
          id?: string;
          kind: string;
          limit_key?: string | null;
          limit_value?: number | null;
          module_key?: string | null;
          organisation_id: string;
          package_key?: string | null;
          source: string;
          updated_at?: string;
          valid_from?: string;
          valid_to?: string | null;
        };
        Update: {
          created_at?: string;
          external_ref?: string | null;
          id?: string;
          kind?: string;
          limit_key?: string | null;
          limit_value?: number | null;
          module_key?: string | null;
          organisation_id?: string;
          package_key?: string | null;
          source?: string;
          updated_at?: string;
          valid_from?: string;
          valid_to?: string | null;
        };
        Relationships: [];
      };
      // ---- Phase 3 (rows typed exactly; inserts/updates are partial — the database validates) ----
      checklist_templates: Tbl<{
        id: string; organisation_id: string; location_id: string | null; name: string;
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
        responded_by: string; responded_at: string; received_at: string;
      }>;
      corrective_actions: Tbl<{
        id: string; organisation_id: string; location_id: string | null; source_type: string;
        source_id: string | null; title: string; details: string | null; status: string;
        due_at: string | null; resolution: string | null; resolved_by: string | null;
        resolved_at: string | null; created_by: string | null; created_at: string;
      }>;
      tasks: Tbl<{
        id: string; organisation_id: string; location_id: string | null; title: string;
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
        shift_label: string; notes: string | null; author_id: string; submitted_at: string;
        acknowledged_by: string | null; acknowledged_at: string | null;
      }>;
      handover_items: Tbl<{
        id: string; organisation_id: string; handover_id: string; kind: string; body: string;
        severity: string; status: string; resolved_by: string | null; resolved_at: string | null;
        converted_task_id: string | null; created_at: string;
      }>;
      sop_categories: Tbl<{
        id: string; organisation_id: string; name: string; archived_at: string | null; created_at: string;
      }>;
      sop_documents: Tbl<{
        id: string; organisation_id: string; category_id: string | null; title: string;
        owner_id: string | null; review_due_on: string | null; current_version_id: string | null;
        archived_at: string | null; created_at: string; updated_at: string;
      }>;
      sop_versions: Tbl<{
        id: string; organisation_id: string; document_id: string; version_no: number; status: string;
        body: string; change_summary: string | null; requires_acknowledgement: boolean;
        target_role_ids: string[]; target_location_ids: string[]; created_by: string | null;
        created_at: string; updated_at: string; submitted_by: string | null; submitted_at: string | null;
        decided_by: string | null; decided_at: string | null; decision_comment: string | null;
        published_at: string | null;
      }>;
      sop_acknowledgements: Tbl<{
        id: string; organisation_id: string; version_id: string; user_id: string; acknowledged_at: string;
      }>;
      staff_profiles: Tbl<{
        membership_id: string; organisation_id: string; job_title: string | null; employment_type: string | null;
        start_date: string | null; phone: string | null; notes: string | null; updated_at: string;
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
        created_by: string | null; created_at: string;
      }>;
      skills: Tbl<{ id: string; organisation_id: string; name: string; archived_at: string | null; created_at: string }>;
      staff_skills: Tbl<{
        id: string; organisation_id: string; membership_id: string; skill_id: string;
        level: "learning" | "competent" | "trainer"; signed_off_by: string | null; signed_off_at: string;
      }>;
      courses: Tbl<{
        id: string; organisation_id: string; title: string; description: string | null; valid_months: number | null;
        linked_sop_document_id: string | null; assign_on_sop_publish: boolean; current_version_id: string | null;
        archived_at: string | null; created_by: string | null; created_at: string; updated_at: string;
      }>;
      course_versions: Tbl<{
        id: string; organisation_id: string; course_id: string; version_no: number; status: "draft" | "published" | "superseded";
        pass_mark: number; published_by: string | null; published_at: string | null; created_at: string;
      }>;
      course_lessons: Tbl<{ id: string; organisation_id: string; version_id: string; position: number; title: string; body: string }>;
      course_questions: Tbl<{
        id: string; organisation_id: string; version_id: string; position: number; prompt: string; options: string[];
      }>;
      course_answer_keys: Tbl<{ question_id: string; organisation_id: string; correct_index: number }>;
      training_assignments: Tbl<{
        id: string; organisation_id: string; course_id: string; membership_id: string; user_id: string | null;
        due_on: string | null; status: "assigned" | "completed" | "cancelled"; source: "manual" | "sop"; source_id: string | null;
        assigned_by: string | null; assigned_at: string; completed_at: string | null; completed_version_id: string | null;
        score: number | null;
      }>;
      training_attempts: Tbl<{
        id: string; organisation_id: string; assignment_id: string; version_id: string; user_id: string;
        answers: number[]; score: number; passed: boolean; submitted_at: string;
      }>;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      action_items: {
        Args: { p_organisation_id: string };
        Returns: {
          kind: string; severity: number; title: string; detail: string;
          due_at: string | null; link: string; ref_id: string;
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
        };
        Returns: string;
      };
      sop_transition: {
        Args: { p_version_id: string; p_action: string; p_comment?: string | null };
        Returns: string;
      };
      save_course_draft: {
        Args: { p_organisation_id: string; p_course_id: string | null; p_payload: Json };
        Returns: string;
      };
      publish_course: { Args: { p_course_id: string }; Returns: undefined };
      submit_training_attempt: {
        Args: { p_assignment_id: string; p_answers: number[] };
        Returns: { score: number; passed: boolean; correct: number; total: number }[];
      };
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
