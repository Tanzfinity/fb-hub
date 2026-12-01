// Generated from the Supabase schema. Regenerate with `pnpm db:types` (needs a
// Supabase access token) or via the Supabase dashboard/MCP. Do not edit by hand.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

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
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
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
