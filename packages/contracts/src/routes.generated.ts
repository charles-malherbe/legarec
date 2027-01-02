/* Generated from openapi.json by pnpm openapi. */
export interface paths {
    "/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["HealthController_check"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/session": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["StaffAuthController_session"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["StaffAuthController_login"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/two-factor": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["StaffAuthController_secondFactor"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/two-factor/webauthn": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["StaffAuthController_keyOptions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/setup/totp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["StaffAuthController_startSetup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/setup/totp/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["StaffAuthController_finishSetup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["StaffAuthController_logout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/forgot-password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["StaffAuthController_forgot"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/reset/{token}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["StaffAuthController_resetInfo"];
        put?: never;
        post: operations["StaffAuthController_reset"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/invitation/{token}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["StaffAuthController_invitationInfo"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/invitation/{token}/password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["StaffAuthController_choosePassword"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/invitation/{token}/totp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["StaffAuthController_verifyTotp"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/auth/session": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PartnerAuthController_session"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PartnerAuthController_login"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/auth/two-factor": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PartnerAuthController_secondFactor"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/auth/two-factor/webauthn": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PartnerAuthController_keyOptions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/auth/setup/totp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PartnerAuthController_startSetup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/auth/setup/totp/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PartnerAuthController_finishSetup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PartnerAuthController_logout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/auth/forgot-password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PartnerAuthController_forgot"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/auth/reset/{token}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PartnerAuthController_resetInfo"];
        put?: never;
        post: operations["PartnerAuthController_reset"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/auth/invitation/{token}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PartnerAuthController_invitationInfo"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/auth/invitation/{token}/password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PartnerAuthController_choosePassword"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/auth/invitation/{token}/totp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PartnerAuthController_verifyTotp"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/preferences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["PreferencesController_save"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/auth/preferences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["PartnerPreferencesController_save"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/proof": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ProofController_needed"];
        put?: never;
        post: operations["ProofController_give"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/proof/webauthn": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ProofController_keyOptions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/lock": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LockController_lock"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/auth/unlock": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LockController_unlock"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AccountController_data"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/signature": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AccountController_signature"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/profile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["AccountController_saveProfile"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/absence": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["AccountController_saveAbsence"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/notifications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["AccountController_savePreferences"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["AccountController_changePassword"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/two-factor/totp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountController_startTotp"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/two-factor/totp/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountController_verifyTotp"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/two-factor/webauthn": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountController_keyOptions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/two-factor/webauthn/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountController_verifyKey"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/two-factor": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["AccountController_disable"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/role": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["AccountController_changeOwnRole"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/unlock-code": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["AccountController_chooseUnlockCode"];
        post?: never;
        delete: operations["AccountController_removeUnlockCode"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/sessions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["AccountController_closeSession"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["AccountController_closeOthers"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/vault": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PersonalVaultController_list"];
        put?: never;
        post: operations["PersonalVaultController_add"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/vault/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["PersonalVaultController_change"];
        post?: never;
        delete: operations["PersonalVaultController_remove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/vault/{id}/reveal": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PersonalVaultController_reveal"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["MembersController_list"];
        put?: never;
        post: operations["MembersController_invite"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/members/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["MembersController_change"];
        post?: never;
        delete: operations["MembersController_cancelInvitation"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/members/{id}/invitation-link": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["MembersController_handOverInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/members/{id}/disable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["MembersController_disable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/members/{id}/erase": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["MembersController_remove"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/members/{id}/enable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["MembersController_enable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/members/{id}/role": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["MembersController_changeRole"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/members/{id}/extension": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["MembersController_setExtension"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/members/{id}/reset-link": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["MembersController_sendResetLink"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/members/{id}/require-2fa": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["MembersController_requireSecondFactor"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/members/{id}/reset-2fa": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["MembersController_resetSecondFactor"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/members/{id}/unlock": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["MembersController_unlock"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/delegations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DelegationsController_data"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/delegations/{holder}/{kind}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["DelegationsController_set"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/support-tickets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SupportController_open"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/notifications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["NotificationsController_list"];
        put: operations["NotificationsController_mark"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/notifications/read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["NotificationsController_markRead"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/ai-summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AiController_regenerate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/ai-summary/report": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AiController_report"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/ai/journal": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiJournalController_journal"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/ai/journal/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiJournalController_export"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reminders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RemindersController_agenda"];
        put?: never;
        post: operations["RemindersController_plan"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reminders/calendar": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RemindersController_calendar"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reminders/targets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RemindersController_targets"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reminders/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["RemindersController_change"];
        post?: never;
        delete: operations["RemindersController_remove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reminder-scenarios": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ScenariosController_list"];
        put?: never;
        post: operations["ScenariosController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reminder-scenarios/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["ScenariosController_change"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reminder-scenarios/{id}/visibility": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["ScenariosController_visibility"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/sendings/uncertain": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["UncertainSendingsController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/sendings/{id}/settlement": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["UncertainSendingsController_settle"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/letters/imports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LetterImportsController_list"];
        put?: never;
        post: operations["LetterImportsController_ask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/letters/imports/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["LetterImportsController_decide"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/letters/imports/{id}/case": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["LetterImportsController_unmatch"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/imports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["EmailImportsController_list"];
        put?: never;
        post: operations["EmailImportsController_ask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/compose": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ComposeController_data"];
        put?: never;
        post: operations["ComposeController_compose"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/compose/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ComposeController_preview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/compose/email": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ComposeController_email"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/compose/recipients": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ComposeController_recipients"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/compose/draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ComposeController_draft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/hooks/resend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["HooksController_resendEvent"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/hooks/mysendingbox": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["HooksController_letterEvent"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/hooks/smspartner/{token}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["HooksController_smsReply"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/public/site": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SiteController_read"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/public/contact": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SiteController_contact"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/litigation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LitigationController_open"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/litigation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LitigationController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/litigation/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["LitigationController_describe"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/litigation/{id}/stage": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LitigationController_advance"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/litigation/{id}/consent": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LitigationController_consent"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/deposits": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DepositsController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/deposits/{id}/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DepositsController_accept"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/deposits/{id}/refuse": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DepositsController_refuse"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/imports/creditors/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["StaffImportsController_read"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/imports/{id}/columns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["StaffImportsController_columns"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/imports/{id}/ai-columns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["StaffImportsController_proposal"];
        put?: never;
        post: operations["StaffImportsController_askColumns"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/imports/ai-columns/{id}/decision": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["StaffImportsController_decide"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/imports/{id}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["StaffImportsController_confirm"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/remittances/statements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["RemittancesController_askStatement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/remittances/statements/{id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RemittancesController_statementFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/remittances/draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RemittancesController_draft"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/remittances/clawbacks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RemittancesController_clawbacks"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/remittances/draft/{creditorId}/lines": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RemittancesController_draftLines"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/remittances": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RemittancesController_list"];
        put?: never;
        post: operations["RemittancesController_validate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/remittances/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RemittancesController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/remittances/{id}/lines/{creditorId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RemittancesController_lines"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/remittances/{id}/paid": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["RemittancesController_paid"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/credit-notes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CreditNotesController_list"];
        put?: never;
        post: operations["CreditNotesController_issue"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/credit-notes/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CreditNotesController_preview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/credit-notes/drafts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CreditNotesController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/credit-notes/drafts/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["CreditNotesController_change"];
        post?: never;
        delete: operations["CreditNotesController_remove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/billing": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["BillingController_read"];
        put?: never;
        post: operations["BillingController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/billing/statistics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["BillingController_statistics"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/billing/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["BillingController_preview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/billing/drafts/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["BillingController_removeDraft"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/billing/{id}/decision": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["BillingController_decide"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/billing/{id}/settlement": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["BillingController_settle"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/billing/{id}/pdf": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["BillingController_askPdf"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/billing/{id}/recipients": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["BillingController_recipients"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/billing/pdfs/{id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["BillingController_pdfFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/gdpr/requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GdprController_list"];
        put?: never;
        post: operations["GdprController_add"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/gdpr/requests/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["GdprController_answer"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/gdpr/requests/{id}/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["GdprController_export"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/gdpr/requests/{id}/erasure": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GdprController_erasure"];
        put?: never;
        post: operations["GdprController_erase"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/dashboard": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DashboardController_read"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/dashboard/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DashboardController_export"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/dashboard/priorities/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["DashboardController_mark"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ReportsController_read"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reports/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ReportsController_export"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reports/pdf": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ReportsController_askPdf"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reports/pdfs/{id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ReportsController_pdfFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reports/ai-comment": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ReportsController_comment"];
        put?: never;
        post: operations["ReportsController_askComment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reports/ai-comment/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["ReportsController_decideComment"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reports/scheduled": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ReportsController_add"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reports/scheduled/{id}/settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["ReportsController_change"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/reports/scheduled/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["ReportsController_toggle"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditor-reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CreditorReportsController_read"];
        put: operations["CreditorReportsController_save"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditor-reports/ai": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CreditorReportsController_ask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditor-reports/ai/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["CreditorReportsController_decide"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditor-reports/send": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CreditorReportsController_send"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/report-templates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ReportTemplatesController_list"];
        put?: never;
        post: operations["ReportTemplatesController_add"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/report-templates/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["ReportTemplatesController_change"];
        post?: never;
        delete: operations["ReportTemplatesController_remove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/report-templates/ai": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ReportTemplatesController_ask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/report-templates/ai/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ReportTemplatesController_suggestion"];
        put: operations["ReportTemplatesController_decide"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/account/activity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ActivityController_own"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/members/{id}/activity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ActivityController_member"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/team": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["TeamController_read"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/team/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["TeamController_export"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/secrets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SecretsController_list"];
        put?: never;
        post: operations["SecretsController_save"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/secrets/{id}/rotate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SecretsController_renew"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/secrets/{id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SecretsController_revoke"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/secrets/{id}/keep": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SecretsController_keep"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/secrets/{id}/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SecretsController_test"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/service-accounts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ServiceAccountsController_list"];
        put?: never;
        post: operations["ServiceAccountsController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/service-accounts/{id}/renew": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ServiceAccountsController_renew"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/service-accounts/{id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ServiceAccountsController_revoke"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/api-keys": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ApiKeysController_list"];
        put?: never;
        post: operations["ApiKeysController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/api-keys/{id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ApiKeysController_revoke"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/open/account": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Vérifier sa clé
         * @description Répond avec le nom de la clé et son dernier jour de validité. À appeler en premier.
         */
        get: operations["OpenController_account"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/open/cases/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Chercher des dossiers
         * @description La recherche voyage dans le corps de la requête, jamais dans l’adresse : un nom ne doit pas rester dans un journal.
         */
        post: operations["OpenController_search"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/open/cases/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Lire un dossier
         * @description Le dossier, ses montants et ses factures. Chaque lecture est notée dans le journal d’audit du cabinet.
         */
        get: operations["OpenController_case"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/open/creditors": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Lister les créanciers
         * @description Tous les créanciers actifs, avec leurs chiffres.
         */
        get: operations["OpenController_creditorList"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/open/creditors/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Lire un créancier
         * @description Le créancier, ses chiffres et la date de son mandat.
         */
        get: operations["OpenController_creditor"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/open/figures": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Lire les chiffres du jour
         * @description Les chiffres du tableau de bord du cabinet.
         */
        get: operations["OpenController_figures"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/docs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DocsController_page"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/docs/openapi.json": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DocsController_json"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/service/whoami": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ServiceController_whoami"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/mailboxes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["MailboxesController_list"];
        put?: never;
        post: operations["MailboxesController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/mailboxes/requests/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["MailboxesController_refuse"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/mailboxes/{id}/password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["MailboxesController_password"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/mailboxes/{id}/redirections": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["MailboxesController_redirect"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/mailboxes/{id}/redirections/{redirectionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["MailboxesController_changeRedirection"];
        post?: never;
        delete: operations["MailboxesController_removeRedirection"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/mailboxes/{id}/auto-reply": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["MailboxesController_saveReply"];
        post?: never;
        delete: operations["MailboxesController_removeReply"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/mailboxes/{id}/remove": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["MailboxesController_remove"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["EmailsController_inbox"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EmailsController_search"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/refresh": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EmailsController_refresh"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/drafts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EmailsController_saveDraft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/drafts/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["EmailsController_removeDraft"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EmailsController_send"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/ai-subject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EmailsController_askSubject"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/ai-subject/{askId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["EmailsController_subject"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/recipients": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EmailsController_recipients"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/{id}/read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EmailsController_read"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/{id}/archive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["EmailsController_archive"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/{id}/category": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["EmailsController_category"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/{id}/cases": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["EmailsController_matches"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/{id}/link": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EmailsController_link"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/{id}/ai-draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EmailsController_aiDraft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/{id}/replies": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EmailsController_reply"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/{id}/forward-recipients": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["EmailsController_forwardRecipients"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/emails/{id}/forward": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EmailsController_forward"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/sms": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SmsController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/sms/{id}/templates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SmsController_templates"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/sms/{id}/read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SmsController_read"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/sms/{id}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SmsController_send"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/sms/{id}/ai-draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SmsController_aiDraft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/sms/{id}/link": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SmsController_link"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/sms/{id}/stop-lift": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SmsController_liftStop"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/settings/{scope}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SettingsController_hub"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/settings/{scope}/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SettingsController_section"];
        put: operations["SettingsController_save"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/legal-notice": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["StaffLegalNoticeController_read"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/legal-notice": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PartnerLegalNoticeController_read"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/legal-notice": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DebtorLegalNoticeController_read"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/commissions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AccountingController_commissions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/commissions/{id}/issue": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingController_issue"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/switch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AccountingController_switchState"];
        put: operations["AccountingController_setSwitch"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AccountingController_bank"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank/connection": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingController_connect"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank/disconnection": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingController_disconnect"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank/imports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingController_importStatement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank/transactions/{id}/match": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingController_match"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank/transactions/{id}/undo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingController_undo"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank/transactions/{id}/out-of-scope": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingController_outOfScope"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank/transactions/{id}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingController_restore"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank/transactions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AccountingController_transactions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank/invoices/unpaid": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AccountingController_unpaid"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank/proposals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AccountingController_proposals"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank/transactions/{id}/proposals/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingController_accept"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank/transactions/{id}/proposals/reject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingController_reject"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank/sync": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AccountingController_sync"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/accounting/bank/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AccountingController_exportReconciliation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/services-status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ServicesStatusController_status"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/firm-signature": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FirmSignatureController_view"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/firm-signature/signer": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["FirmSignatureController_choose"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/firm-signature/image": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["FirmSignatureController_upload"];
        delete: operations["FirmSignatureController_withdraw"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditors": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CreditorsController_list"];
        put?: never;
        post: operations["CreditorsController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditors/figures": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CreditorsController_figures"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditors/choices": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CreditorsController_choices"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditors/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CreditorsController_detail"];
        put: operations["CreditorsController_change"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditors/{id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CreditorsController_file"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditors/{id}/amendments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CreditorsController_amend"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditors/{id}/agreement": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CreditorsController_agreement"];
        put?: never;
        post: operations["CreditorsController_putAgreement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditors/{id}/agreement/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CreditorsController_agreementFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditors/{id}/bank-accounts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CreditorsController_replace"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditors/{id}/bank-accounts/{accountId}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CreditorsController_confirm"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/creditors/{id}/bank-accounts/{accountId}/reveal": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CreditorsController_reveal"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_search"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_export"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/exchanges": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_exchangeList"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/exchanges/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_exportExchanges"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/choices": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CasesController_choices"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_check"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/assign": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_assign"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/notes/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_previewNotes"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/notes/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_importNotes"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/reminders/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_previewReminders"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/reminders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_remindMany"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_open"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CasesController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/invoices": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_addInvoices"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/invoices/{invoiceId}/state": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["CasesController_changeInvoiceState"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/access-code": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CasesController_accessCode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/access-code/regenerate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_renewAccessCode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/notes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_addNote"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/reminders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_remind"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/debtor": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["CasesController_correctDebtor"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/debtor-details": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["CasesController_changeDebtorDetails"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/address/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_confirmAddress"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/coordinates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CasesController_addContact"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/coordinates/{coordinateId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["CasesController_changeContact"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/comments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CaseCommentsController_list"];
        put?: never;
        post: operations["CaseCommentsController_add"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/comments/{commentId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["CaseCommentsController_change"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/comments/{commentId}/deleted": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["CaseCommentsController_remove"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/creditor-files": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CreditorFilesController_ask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/creditor-files/{fileId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CreditorFilesController_state"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/notes/ai-draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CaseNoteDraftsController_ask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/notes/ai-draft/{askId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CaseNoteDraftsController_draft"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/creditor-requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CreditorRequestsController_ask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/creditor-requests/ai-draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CreditorRequestsController_askDraft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/creditor-requests/ai-draft/{askId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CreditorRequestsController_draft"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/creditor-requests/{requestId}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["CreditorRequestsController_cancel"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/dispute/lift": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DisputeLiftController_lift"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/hold": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CaseHoldController_hold"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/hold/lift": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CaseHoldController_resume"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/payment-links": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PaymentLinksController_send"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/insolvency-lift": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["InsolvencyController_lift"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/bodacc-refresh": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["BodaccController_refresh"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/insolvency-restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["BodaccController_restore"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/contact-suggestions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CompanyContactsController_read"];
        put?: never;
        post: operations["CompanyContactsController_ask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/contact-suggestions/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CompanyContactsController_lookFor"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/calls": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CallsController_queue"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/calls/campaigns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CallsController_campaignList"];
        put?: never;
        post: operations["CallsController_addCampaign"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/calls/campaigns/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["CallsController_archiveCampaign"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/calls/incoming": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CallsController_incoming"];
        put: operations["CallsController_takeIncoming"];
        post: operations["CallsController_told"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/calls/recordings/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CallsController_recording"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/calls/transcripts/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CallsController_transcript"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/calls/{id}/hangup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CallsController_hangup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/calls/{id}/qualification": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CallsController_qualify"];
        delete: operations["CallsController_unqualify"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/calls/{id}/ai-summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CallsController_aiSummary"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/calls/{id}/ai-decision": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["CallsController_aiDecision"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/payments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PaymentsController_record"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/payments/{paymentId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["PaymentsController_change"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/payment-plans": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PlansController_list"];
        put?: never;
        post: operations["PlansController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/payment-plans/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PlansController_export"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/payment-plans/simulation/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PlansController_simulation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/payment-plans/{id}/revision": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PlansController_revise"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/payment-plans/{id}/cancellation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PlansController_cancel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/payment-plans/{id}/deletion": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PlansController_discard"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/payment-plans/requests/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["PlansController_decide"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/payment-plans/{id}/signature": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PlansController_signature"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/payment-plans/{id}/reminder": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PlansController_remind"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/interest-rates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["InterestRatesController_list"];
        put: operations["InterestRatesController_save"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/interest-rates/removal": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["InterestRatesController_remove"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DocumentsController_search"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DocumentsController_import"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/{id}/cases": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DocumentsController_cases"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/{id}/attach": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DocumentsController_attach"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/{id}/share": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DocumentsController_share"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/trash": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DocumentsController_trashed"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/{id}/trash": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DocumentsController_trash"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/{id}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DocumentsController_restore"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/{id}/send": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DocumentsController_send"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/{id}/history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DocumentsController_history"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/{id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DocumentsController_file"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/{id}/proof": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DocumentsController_proof"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/documents/{id}/original": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DocumentsController_original"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/templates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["TemplatesController_list"];
        put?: never;
        post: operations["TemplatesController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/templates/previews/{id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["TemplatesController_previewFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/templates/{id}/render": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["TemplatesController_render"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/templates/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["TemplatesController_detail"];
        put?: never;
        post?: never;
        delete: operations["TemplatesController_remove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/templates/{id}/hide": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TemplatesController_hide"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/templates/{id}/show": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TemplatesController_show"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/templates/{id}/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TemplatesController_import"];
        delete: operations["TemplatesController_cancel"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/templates/{id}/import/undo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TemplatesController_undo"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/templates/{id}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TemplatesController_restore"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/templates/{id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TemplatesController_submit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/templates/{id}/draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TemplatesController_draft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/templates/{id}/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TemplatesController_preview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/templates/{id}/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TemplatesController_test"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/templates/{id}/review": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TemplatesController_review"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/transactional-emails": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["TransactionalEmailsController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/transactional-emails/{id}/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["TransactionalEmailsController_preview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/transactional-emails/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["TransactionalEmailsController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/transactional-emails/{id}/draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TransactionalEmailsController_draft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/transactional-emails/{id}/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TransactionalEmailsController_import"];
        delete: operations["TransactionalEmailsController_cancel"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/transactional-emails/{id}/import/undo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TransactionalEmailsController_undo"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/transactional-emails/{id}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TransactionalEmailsController_restore"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/transactional-emails/{id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TransactionalEmailsController_submit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/transactional-emails/{id}/review": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TransactionalEmailsController_review"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/session": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DebtorController_session"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/access": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DebtorController_access"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DebtorController_logout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/cases/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DebtorController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/links/{token}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DebtorController_link"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/code-by-sms": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DebtorController_codeBySms"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/limited/payment": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DebtorController_limitedPayment"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/limited/rib/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DebtorController_limitedRib"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/limited/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DebtorController_limitedMessage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/cases/{id}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DebtorController_list"];
        put?: never;
        post: operations["DebtorController_write"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/cases/{id}/messages/read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DebtorController_read"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/cases/{id}/requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DebtorController_request"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/cases/{id}/plan/acceptance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DebtorController_accept"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/cases/{id}/plan/signature-code": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DebtorController_askCode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/cases/{id}/plan/signature": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DebtorController_sign"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/cases/{id}/plan/signed-file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DebtorController_signedFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/cases/{id}/plan/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DebtorController_planFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/cases/{id}/receipts/{receipt}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DebtorController_receiptFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/cases/{id}/invoices/{invoice}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DebtorController_invoiceFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/attachments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DebtorController_attach"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/cases/{id}/portal-messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["StaffPortalController_answer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/dashboard": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalController_dashboard"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/payouts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalController_payouts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/documents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalController_documents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalController_reports"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/agreement": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalController_agreement"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/agreement/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalController_agreementFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/documents/{id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalController_file"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/statement": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalController_statement"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/statement/pdf": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PortalController_askStatementPdf"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/statement/pdfs/{id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalController_statementPdf"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/billing": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalController_billing"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/billing/{id}/pdf": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PortalController_askBillingPdf"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/billing/pdfs/{id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalController_billingPdf"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/cases": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalController_cases"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/cases/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/plans/{id}/decision": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PortalController_decide"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/claims": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PortalController_deposit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/attachments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PortalController_attach"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/imports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PortalController_readImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/imports/{id}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PortalController_confirm"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PortalRequestsController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/requests/{id}/answer": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PortalRequestsController_answer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/shell": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ShellController_shell"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ShellController_search"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/enrichment/jobs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["EnrichmentController_list"];
        put?: never;
        post: operations["EnrichmentController_send"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/enrichment/jobs/{id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["EnrichmentController_file"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/enrichment/jobs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["EnrichmentController_remove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/email-check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EmailCheckController_staff"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/partner/portal/email-check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EmailCheckController_partner"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/debtor/limited/email-check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["EmailCheckController_debtor"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: never;
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    HealthController_check: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        status: "ok";
                    };
                };
            };
        };
    };
    StaffAuthController_session: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        userId: string;
                        firstName: string;
                        lastName: string;
                        /** Format: email */
                        email: string;
                        login: string | null;
                        /** @enum {string} */
                        role: "DEVELOPER" | "DIRECTOR" | "COLLECTION_MANAGER" | "CLAIMS_OFFICER" | "CREDITOR";
                        activeDelegations: ("TECHNICAL" | "ADMINISTRATIVE")[];
                        directorName: string;
                        twoFactorEnabled: boolean;
                        extension: string | null;
                        preferences: {
                            /** @enum {string} */
                            theme: "light" | "dark" | "system";
                            /** @enum {string} */
                            density: "comfortable" | "compact";
                            display: {
                                lowVision: boolean;
                                /** @enum {number} */
                                textSize: 100 | 110 | 120 | 130 | 140 | 150;
                                /** @enum {string} */
                                contrast: "standard" | "enhanced" | "high";
                                /** @enum {string} */
                                spacing: "standard" | "airy";
                                /** @enum {string} */
                                font: "roboto" | "legible";
                                underlineLinks: boolean;
                                strongFocus: boolean;
                                iconLabels: boolean;
                                /** @enum {string} */
                                messages: "normal" | "persistent";
                                /** @enum {string} */
                                motion: "device" | "reduced";
                            };
                            displayChosen: boolean;
                            menuCollapsed: boolean;
                            menuClosedGroups: string[];
                        };
                        unlockCode?: boolean;
                    } | {
                        /** @enum {boolean} */
                        locked: true;
                        firstName: string;
                        initials: string;
                    };
                };
            };
        };
    };
    StaffAuthController_login: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        status: "OK";
                        session: {
                            userId: string;
                            firstName: string;
                            lastName: string;
                            /** Format: email */
                            email: string;
                            login: string | null;
                            /** @enum {string} */
                            role: "DEVELOPER" | "DIRECTOR" | "COLLECTION_MANAGER" | "CLAIMS_OFFICER" | "CREDITOR";
                            activeDelegations: ("TECHNICAL" | "ADMINISTRATIVE")[];
                            directorName: string;
                            twoFactorEnabled: boolean;
                            extension: string | null;
                            preferences: {
                                /** @enum {string} */
                                theme: "light" | "dark" | "system";
                                /** @enum {string} */
                                density: "comfortable" | "compact";
                                display: {
                                    lowVision: boolean;
                                    /** @enum {number} */
                                    textSize: 100 | 110 | 120 | 130 | 140 | 150;
                                    /** @enum {string} */
                                    contrast: "standard" | "enhanced" | "high";
                                    /** @enum {string} */
                                    spacing: "standard" | "airy";
                                    /** @enum {string} */
                                    font: "roboto" | "legible";
                                    underlineLinks: boolean;
                                    strongFocus: boolean;
                                    iconLabels: boolean;
                                    /** @enum {string} */
                                    messages: "normal" | "persistent";
                                    /** @enum {string} */
                                    motion: "device" | "reduced";
                                };
                                displayChosen: boolean;
                                menuCollapsed: boolean;
                                menuClosedGroups: string[];
                            };
                            unlockCode?: boolean;
                        } | null;
                    } | {
                        /** @enum {string} */
                        status: "TWO_FACTOR";
                        methods: ("TOTP" | "WEBAUTHN")[];
                    } | {
                        /** @enum {string} */
                        status: "SETUP_REQUIRED";
                    } | {
                        /** @enum {string} */
                        status: "WRONG_PORTAL";
                        /** @enum {string} */
                        portal: "espace" | "partenaires";
                        url: string;
                    };
                };
            };
        };
    };
    StaffAuthController_secondFactor: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        status: "OK";
                        session: {
                            userId: string;
                            firstName: string;
                            lastName: string;
                            /** Format: email */
                            email: string;
                            login: string | null;
                            /** @enum {string} */
                            role: "DEVELOPER" | "DIRECTOR" | "COLLECTION_MANAGER" | "CLAIMS_OFFICER" | "CREDITOR";
                            activeDelegations: ("TECHNICAL" | "ADMINISTRATIVE")[];
                            directorName: string;
                            twoFactorEnabled: boolean;
                            extension: string | null;
                            preferences: {
                                /** @enum {string} */
                                theme: "light" | "dark" | "system";
                                /** @enum {string} */
                                density: "comfortable" | "compact";
                                display: {
                                    lowVision: boolean;
                                    /** @enum {number} */
                                    textSize: 100 | 110 | 120 | 130 | 140 | 150;
                                    /** @enum {string} */
                                    contrast: "standard" | "enhanced" | "high";
                                    /** @enum {string} */
                                    spacing: "standard" | "airy";
                                    /** @enum {string} */
                                    font: "roboto" | "legible";
                                    underlineLinks: boolean;
                                    strongFocus: boolean;
                                    iconLabels: boolean;
                                    /** @enum {string} */
                                    messages: "normal" | "persistent";
                                    /** @enum {string} */
                                    motion: "device" | "reduced";
                                };
                                displayChosen: boolean;
                                menuCollapsed: boolean;
                                menuClosedGroups: string[];
                            };
                            unlockCode?: boolean;
                        } | null;
                    } | {
                        /** @enum {string} */
                        status: "TWO_FACTOR";
                        methods: ("TOTP" | "WEBAUTHN")[];
                    } | {
                        /** @enum {string} */
                        status: "SETUP_REQUIRED";
                    } | {
                        /** @enum {string} */
                        status: "WRONG_PORTAL";
                        /** @enum {string} */
                        portal: "espace" | "partenaires";
                        url: string;
                    };
                };
            };
        };
    };
    StaffAuthController_keyOptions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        challenge: string;
                    } & {
                        [key: string]: unknown;
                    };
                };
            };
        };
    };
    StaffAuthController_startSetup: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        uri: string;
                        key: string;
                    };
                };
            };
        };
    };
    StaffAuthController_finishSetup: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        backupCodes: string[];
                        session: {
                            userId: string;
                            firstName: string;
                            lastName: string;
                            /** Format: email */
                            email: string;
                            login: string | null;
                            /** @enum {string} */
                            role: "DEVELOPER" | "DIRECTOR" | "COLLECTION_MANAGER" | "CLAIMS_OFFICER" | "CREDITOR";
                            activeDelegations: ("TECHNICAL" | "ADMINISTRATIVE")[];
                            directorName: string;
                            twoFactorEnabled: boolean;
                            extension: string | null;
                            preferences: {
                                /** @enum {string} */
                                theme: "light" | "dark" | "system";
                                /** @enum {string} */
                                density: "comfortable" | "compact";
                                display: {
                                    lowVision: boolean;
                                    /** @enum {number} */
                                    textSize: 100 | 110 | 120 | 130 | 140 | 150;
                                    /** @enum {string} */
                                    contrast: "standard" | "enhanced" | "high";
                                    /** @enum {string} */
                                    spacing: "standard" | "airy";
                                    /** @enum {string} */
                                    font: "roboto" | "legible";
                                    underlineLinks: boolean;
                                    strongFocus: boolean;
                                    iconLabels: boolean;
                                    /** @enum {string} */
                                    messages: "normal" | "persistent";
                                    /** @enum {string} */
                                    motion: "device" | "reduced";
                                };
                                displayChosen: boolean;
                                menuCollapsed: boolean;
                                menuClosedGroups: string[];
                            };
                            unlockCode?: boolean;
                        } | null;
                    };
                };
            };
        };
    };
    StaffAuthController_logout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    StaffAuthController_forgot: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    StaffAuthController_resetInfo: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: email */
                        email: string;
                        firstName: string;
                        invitedBy?: string;
                        /** @enum {string} */
                        role?: "DEVELOPER" | "DIRECTOR" | "COLLECTION_MANAGER" | "CLAIMS_OFFICER" | "CREDITOR";
                        twoFactorRequired: boolean;
                    };
                };
            };
        };
    };
    StaffAuthController_reset: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    StaffAuthController_invitationInfo: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: email */
                        email: string;
                        firstName: string;
                        invitedBy?: string;
                        /** @enum {string} */
                        role?: "DEVELOPER" | "DIRECTOR" | "COLLECTION_MANAGER" | "CLAIMS_OFFICER" | "CREDITOR";
                        twoFactorRequired: boolean;
                    };
                };
            };
        };
    };
    StaffAuthController_choosePassword: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        totpKey: string;
                    };
                };
            };
        };
    };
    StaffAuthController_verifyTotp: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        backupCodes: string[];
                    };
                };
            };
        };
    };
    PartnerAuthController_session: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        userId: string;
                        firstName: string;
                        lastName: string;
                        /** Format: email */
                        email: string;
                        creditor: {
                            id: string;
                            name: string;
                            initials: string;
                            siren: string;
                        };
                        officer: string;
                        preferences: {
                            /** @enum {string} */
                            theme: "light" | "dark" | "system";
                            display: {
                                lowVision: boolean;
                                /** @enum {number} */
                                textSize: 100 | 110 | 120 | 130 | 140 | 150;
                                /** @enum {string} */
                                contrast: "standard" | "enhanced" | "high";
                                /** @enum {string} */
                                spacing: "standard" | "airy";
                                /** @enum {string} */
                                font: "roboto" | "legible";
                                underlineLinks: boolean;
                                strongFocus: boolean;
                                iconLabels: boolean;
                                /** @enum {string} */
                                messages: "normal" | "persistent";
                                /** @enum {string} */
                                motion: "device" | "reduced";
                            };
                            displayChosen: boolean;
                        };
                    };
                };
            };
        };
    };
    PartnerAuthController_login: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        status: "OK";
                        session: {
                            userId: string;
                            firstName: string;
                            lastName: string;
                            /** Format: email */
                            email: string;
                            login: string | null;
                            /** @enum {string} */
                            role: "DEVELOPER" | "DIRECTOR" | "COLLECTION_MANAGER" | "CLAIMS_OFFICER" | "CREDITOR";
                            activeDelegations: ("TECHNICAL" | "ADMINISTRATIVE")[];
                            directorName: string;
                            twoFactorEnabled: boolean;
                            extension: string | null;
                            preferences: {
                                /** @enum {string} */
                                theme: "light" | "dark" | "system";
                                /** @enum {string} */
                                density: "comfortable" | "compact";
                                display: {
                                    lowVision: boolean;
                                    /** @enum {number} */
                                    textSize: 100 | 110 | 120 | 130 | 140 | 150;
                                    /** @enum {string} */
                                    contrast: "standard" | "enhanced" | "high";
                                    /** @enum {string} */
                                    spacing: "standard" | "airy";
                                    /** @enum {string} */
                                    font: "roboto" | "legible";
                                    underlineLinks: boolean;
                                    strongFocus: boolean;
                                    iconLabels: boolean;
                                    /** @enum {string} */
                                    messages: "normal" | "persistent";
                                    /** @enum {string} */
                                    motion: "device" | "reduced";
                                };
                                displayChosen: boolean;
                                menuCollapsed: boolean;
                                menuClosedGroups: string[];
                            };
                            unlockCode?: boolean;
                        } | null;
                    } | {
                        /** @enum {string} */
                        status: "TWO_FACTOR";
                        methods: ("TOTP" | "WEBAUTHN")[];
                    } | {
                        /** @enum {string} */
                        status: "SETUP_REQUIRED";
                    } | {
                        /** @enum {string} */
                        status: "WRONG_PORTAL";
                        /** @enum {string} */
                        portal: "espace" | "partenaires";
                        url: string;
                    };
                };
            };
        };
    };
    PartnerAuthController_secondFactor: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        status: "OK";
                        session: {
                            userId: string;
                            firstName: string;
                            lastName: string;
                            /** Format: email */
                            email: string;
                            login: string | null;
                            /** @enum {string} */
                            role: "DEVELOPER" | "DIRECTOR" | "COLLECTION_MANAGER" | "CLAIMS_OFFICER" | "CREDITOR";
                            activeDelegations: ("TECHNICAL" | "ADMINISTRATIVE")[];
                            directorName: string;
                            twoFactorEnabled: boolean;
                            extension: string | null;
                            preferences: {
                                /** @enum {string} */
                                theme: "light" | "dark" | "system";
                                /** @enum {string} */
                                density: "comfortable" | "compact";
                                display: {
                                    lowVision: boolean;
                                    /** @enum {number} */
                                    textSize: 100 | 110 | 120 | 130 | 140 | 150;
                                    /** @enum {string} */
                                    contrast: "standard" | "enhanced" | "high";
                                    /** @enum {string} */
                                    spacing: "standard" | "airy";
                                    /** @enum {string} */
                                    font: "roboto" | "legible";
                                    underlineLinks: boolean;
                                    strongFocus: boolean;
                                    iconLabels: boolean;
                                    /** @enum {string} */
                                    messages: "normal" | "persistent";
                                    /** @enum {string} */
                                    motion: "device" | "reduced";
                                };
                                displayChosen: boolean;
                                menuCollapsed: boolean;
                                menuClosedGroups: string[];
                            };
                            unlockCode?: boolean;
                        } | null;
                    } | {
                        /** @enum {string} */
                        status: "TWO_FACTOR";
                        methods: ("TOTP" | "WEBAUTHN")[];
                    } | {
                        /** @enum {string} */
                        status: "SETUP_REQUIRED";
                    } | {
                        /** @enum {string} */
                        status: "WRONG_PORTAL";
                        /** @enum {string} */
                        portal: "espace" | "partenaires";
                        url: string;
                    };
                };
            };
        };
    };
    PartnerAuthController_keyOptions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        challenge: string;
                    } & {
                        [key: string]: unknown;
                    };
                };
            };
        };
    };
    PartnerAuthController_startSetup: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        uri: string;
                        key: string;
                    };
                };
            };
        };
    };
    PartnerAuthController_finishSetup: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        backupCodes: string[];
                        session: {
                            userId: string;
                            firstName: string;
                            lastName: string;
                            /** Format: email */
                            email: string;
                            login: string | null;
                            /** @enum {string} */
                            role: "DEVELOPER" | "DIRECTOR" | "COLLECTION_MANAGER" | "CLAIMS_OFFICER" | "CREDITOR";
                            activeDelegations: ("TECHNICAL" | "ADMINISTRATIVE")[];
                            directorName: string;
                            twoFactorEnabled: boolean;
                            extension: string | null;
                            preferences: {
                                /** @enum {string} */
                                theme: "light" | "dark" | "system";
                                /** @enum {string} */
                                density: "comfortable" | "compact";
                                display: {
                                    lowVision: boolean;
                                    /** @enum {number} */
                                    textSize: 100 | 110 | 120 | 130 | 140 | 150;
                                    /** @enum {string} */
                                    contrast: "standard" | "enhanced" | "high";
                                    /** @enum {string} */
                                    spacing: "standard" | "airy";
                                    /** @enum {string} */
                                    font: "roboto" | "legible";
                                    underlineLinks: boolean;
                                    strongFocus: boolean;
                                    iconLabels: boolean;
                                    /** @enum {string} */
                                    messages: "normal" | "persistent";
                                    /** @enum {string} */
                                    motion: "device" | "reduced";
                                };
                                displayChosen: boolean;
                                menuCollapsed: boolean;
                                menuClosedGroups: string[];
                            };
                            unlockCode?: boolean;
                        } | null;
                    };
                };
            };
        };
    };
    PartnerAuthController_logout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PartnerAuthController_forgot: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PartnerAuthController_resetInfo: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: email */
                        email: string;
                        firstName: string;
                        invitedBy?: string;
                        /** @enum {string} */
                        role?: "DEVELOPER" | "DIRECTOR" | "COLLECTION_MANAGER" | "CLAIMS_OFFICER" | "CREDITOR";
                        twoFactorRequired: boolean;
                    };
                };
            };
        };
    };
    PartnerAuthController_reset: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PartnerAuthController_invitationInfo: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: email */
                        email: string;
                        firstName: string;
                        invitedBy?: string;
                        /** @enum {string} */
                        role?: "DEVELOPER" | "DIRECTOR" | "COLLECTION_MANAGER" | "CLAIMS_OFFICER" | "CREDITOR";
                        twoFactorRequired: boolean;
                    };
                };
            };
        };
    };
    PartnerAuthController_choosePassword: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        totpKey: string;
                    };
                };
            };
        };
    };
    PartnerAuthController_verifyTotp: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        backupCodes: string[];
                    };
                };
            };
        };
    };
    PreferencesController_save: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PartnerPreferencesController_save: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ProofController_needed: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        methods: ("PASSWORD" | "TOTP" | "WEBAUTHN")[];
                    };
                };
            };
        };
    };
    ProofController_give: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ProofController_keyOptions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        challenge: string;
                    } & {
                        [key: string]: unknown;
                    };
                };
            };
        };
    };
    LockController_lock: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    LockController_unlock: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountController_data: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        signature: string[];
                        absence: {
                            substituteId: string;
                            from: string;
                            to: string;
                            autoReply: boolean;
                        };
                        substitutes: {
                            id: string;
                            name: string;
                        }[];
                        passwordChangedOn: string;
                        twoFactor: {
                            enabled: boolean;
                            /** @enum {string|null} */
                            method: "TOTP" | "WEBAUTHN" | null;
                            mandatory: boolean;
                            since: string | null;
                        };
                        sessions: {
                            id: string;
                            device: string;
                            meta: string;
                            mobile: boolean;
                            current: boolean;
                        }[];
                        notifications: {
                            id: string;
                            label: string;
                            detail: string;
                            inApp: boolean;
                            email: boolean;
                        }[];
                        dailySummary: boolean;
                        quietHours: boolean;
                        personalMobile?: string;
                        unlockCode: {
                            set: boolean;
                            since: string | null;
                        };
                    };
                };
            };
        };
    };
    AccountController_signature: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        name: string;
                        role: string;
                        address: string;
                        extension: string | null;
                        phone: string;
                        phoneHref: string;
                        firmAddress: string;
                    };
                };
            };
        };
    };
    AccountController_saveProfile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountController_saveAbsence: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountController_savePreferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountController_changePassword: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountController_startTotp: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        uri: string;
                        key: string;
                    };
                };
            };
        };
    };
    AccountController_verifyTotp: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        backupCodes: string[];
                    };
                };
            };
        };
    };
    AccountController_keyOptions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        challenge: string;
                    } & {
                        [key: string]: unknown;
                    };
                };
            };
        };
    };
    AccountController_verifyKey: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        backupCodes: string[];
                    };
                };
            };
        };
    };
    AccountController_disable: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountController_changeOwnRole: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountController_chooseUnlockCode: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountController_removeUnlockCode: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountController_closeSession: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountController_closeOthers: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PersonalVaultController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            /**
                             * @default LOGIN
                             * @enum {string}
                             */
                            kind: "LOGIN" | "CODE" | "NOTE";
                            name: string;
                            site: string;
                            login: string;
                            /** @default false */
                            twoFactor: boolean;
                            updatedOn: string;
                        }[];
                    };
                };
            };
        };
    };
    PersonalVaultController_add: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PersonalVaultController_change: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PersonalVaultController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PersonalVaultController_reveal: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        password: string;
                        note: string;
                        /** @default  */
                        totp: string;
                    };
                };
            };
        };
    };
    MembersController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        members: {
                            id: string;
                            firstName: string;
                            lastName: string;
                            /** Format: email */
                            email: string;
                            login: string | null;
                            /** @enum {string} */
                            role: "DEVELOPER" | "DIRECTOR" | "COLLECTION_MANAGER" | "CLAIMS_OFFICER" | "CREDITOR";
                            extension: string | null;
                            personalMobile?: string | null;
                            /** @enum {string} */
                            status: "ACTIVE" | "INVITED" | "DISABLED";
                            twoFactor: boolean;
                            cases: number;
                            lastSeen: string;
                            creditor: string | null;
                            sessions: number;
                            twoFactorRequired: boolean;
                            locked: boolean;
                            activity: {
                                what: string;
                                when: string;
                            }[];
                            neverUsed: boolean;
                        }[];
                        canInvite: boolean;
                        canDisable: boolean;
                        canEditExtension: boolean;
                        canSupport: boolean;
                        creditors: {
                            id: string;
                            name: string;
                        }[];
                    };
                };
            };
        };
    };
    MembersController_invite: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MembersController_change: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MembersController_cancelInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MembersController_handOverInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        url: string;
                        expiresAt: string;
                    };
                };
            };
        };
    };
    MembersController_disable: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MembersController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        outcome: "DELETED" | "ANONYMIZED";
                    };
                };
            };
        };
    };
    MembersController_enable: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MembersController_changeRole: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MembersController_setExtension: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MembersController_sendResetLink: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MembersController_requireSecondFactor: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MembersController_resetSecondFactor: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MembersController_unlock: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DelegationsController_data: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        manager: {
                            name: string;
                            administrative: boolean;
                        };
                    };
                };
            };
        };
    };
    DelegationsController_set: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    SupportController_open: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        number: string;
                    };
                };
            };
        };
    };
    NotificationsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        /** @enum {string} */
                        kind: "PAYMENT" | "MESSAGE" | "REMINDER" | "LITIGATION" | "CREDITOR" | "SYSTEM";
                        unread: boolean;
                        /** @enum {string} */
                        day: "TODAY" | "YESTERDAY" | "EARLIER";
                        time: string;
                        text: string;
                        meta: string;
                        href: string;
                        cta: string;
                    }[];
                };
            };
        };
    };
    NotificationsController_mark: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    NotificationsController_markRead: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AiController_regenerate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AiController_report: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AiJournalController_journal: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            at: string;
                            /** @enum {string} */
                            feature: "CASE_SUMMARY" | "EMAIL_TRIAGE" | "EMAIL_DRAFT" | "SMS_DRAFT" | "CALL_SUMMARY" | "IMPORT_COLUMNS" | "REPORT_COMMENT" | "CREDITOR_REPORT" | "REPORT_TEMPLATE" | "CREDITOR_REQUEST_DRAFT" | "EMAIL_SUBJECT" | "CASE_NOTE_DRAFT";
                            caseReference: string | null;
                            input: string;
                            model: string | null;
                            promptVersion: string;
                            /** @enum {string} */
                            outcome: "SUGGESTED" | "REFUSED_BY_GUARD" | "FAILED" | "OVER_BUDGET";
                            /** @enum {string} */
                            decision: "PENDING" | "ACCEPTED" | "MODIFIED" | "IGNORED" | "REPORTED";
                            colleague: string | null;
                            tokens: number;
                            costMicro: number;
                        }[];
                        page: number;
                        pageSize: number;
                        total: number;
                        last30Days: {
                            suggested: number;
                            accepted: number;
                            modified: number;
                            ignored: number;
                            reported: number;
                        };
                        monthSpentMicro: number;
                    };
                };
            };
        };
    };
    AiJournalController_export: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fichier Excel (ou CSV avec format=csv), sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    RemindersController_agenda: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: date */
                        today: string;
                        items: {
                            id: string;
                            /** Format: date */
                            date: string;
                            time: string | null;
                            /** @enum {string} */
                            type: "EMAIL" | "SMS" | "CALL" | "LETTER" | "INSTALLMENT" | "COURT_DEADLINE";
                            debtor: string;
                            caseId: string | null;
                            creditorId: string | null;
                            creditor: string;
                            title: string;
                            done: boolean;
                            automatic: boolean;
                            officerId: string | null;
                            canAct: boolean;
                            limit: string | null;
                        }[];
                        weekly: {
                            emails: number;
                            sms: number;
                            letters: number;
                        };
                    };
                };
            };
        };
    };
    RemindersController_plan: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        limit: string | null;
                    };
                };
            };
        };
    };
    RemindersController_calendar: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fichier iCalendar (.ics), sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    RemindersController_targets: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            name: string;
                            creditor: string;
                            reference?: string;
                            siret?: string | null;
                        }[];
                    };
                };
            };
        };
    };
    RemindersController_change: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    RemindersController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ScenariosController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            builtIn: boolean;
                            name: string;
                            /** @enum {string} */
                            audience: "BUSINESS" | "CONSUMER";
                            steps: {
                                day: number;
                                /** @enum {string} */
                                channel: "EMAIL" | "SMS" | "CALL" | "LETTER" | "REGISTERED_LETTER";
                                title: string;
                                active: boolean;
                            }[];
                            hidden: boolean;
                            version: number;
                            uses: number;
                        }[];
                        canEdit: boolean;
                    };
                };
            };
        };
    };
    ScenariosController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    ScenariosController_change: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ScenariosController_visibility: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    UncertainSendingsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            caseId: string;
                            reference: string;
                            siret?: string | null;
                            debtor: string;
                            /** @enum {string} */
                            channel: "EMAIL" | "REGISTERED_LETTER";
                            level: number | null;
                            /** @enum {string|null} */
                            letter: "FRIENDLY" | "FIRM" | "FORMAL_NOTICE" | null;
                            /** Format: date-time */
                            askedAt: string;
                        }[];
                    };
                };
            };
        };
    };
    UncertainSendingsController_settle: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    LetterImportsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            date: string;
                            /** @enum {string} */
                            channel: "LETTER" | "REGISTERED_LETTER";
                            recipient: string | null;
                            company: string | null;
                            line: string | null;
                            postalCode: string | null;
                            city: string | null;
                            tracking: string | null;
                            delivered: string | null;
                            simulated: boolean;
                            suggestions: {
                                id: string;
                                reference: string;
                                siret?: string | null;
                                debtor: string;
                                creditor: string;
                            }[];
                        }[];
                        total: number;
                        run: {
                            /** @enum {string} */
                            state: "ASKED" | "RUNNING" | "DONE" | "FAILED" | "STALLED";
                            since: string;
                            askedAt: string;
                            finishedAt: string | null;
                            read: number;
                            added: number;
                            matched: number;
                            earlier: number;
                            failure: string | null;
                        } | null;
                    };
                };
            };
        };
    };
    LetterImportsController_ask: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    LetterImportsController_decide: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    LetterImportsController_unmatch: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    EmailImportsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        run: {
                            /** @enum {string} */
                            state: "ASKED" | "RUNNING" | "DONE" | "FAILED" | "STALLED";
                            since: string;
                            askedAt: string;
                            finishedAt: string | null;
                            read: number;
                            added: number;
                            known: number;
                            several: number;
                            failure: string | null;
                        } | null;
                    };
                };
            };
        };
    };
    EmailImportsController_ask: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ComposeController_data: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        firm: {
                            name: string;
                            address: string;
                            phone: string;
                            siren: string;
                        };
                        recipients: {
                            caseId: string;
                            name: string;
                            contact: string;
                            address: string[];
                            creditor: string;
                            reference: string;
                            isIndividual: boolean;
                            settled: boolean;
                            /** Format: date */
                            lastReminder: string | null;
                            lastSending: {
                                /** @enum {string} */
                                channel: "EMAIL" | "LETTER" | "REGISTERED_LETTER";
                                /** Format: date */
                                on: string;
                                /** Format: date */
                                freeOn: string | null;
                            } | null;
                            firstLetter: {
                                reference: string;
                                /** Format: date */
                                date: string;
                            } | null;
                            interest: number;
                            invoices: {
                                number: string;
                                /** Format: date */
                                due: string;
                                amount: number;
                            }[];
                            register: {
                                /** @enum {string} */
                                kind: "COMPANY" | "SOLE_TRADER";
                                siret: string;
                            } | null;
                        }[];
                        postage: {
                            LETTER: {
                                price: number;
                                /** Format: date */
                                on: string;
                            } | null;
                            REGISTERED_LETTER: {
                                price: number;
                                /** Format: date */
                                on: string;
                            } | null;
                        };
                        batch: {
                            creditors: {
                                id: string;
                                name: string;
                            }[];
                            debtors: number;
                            invoices: number;
                            amount: number;
                            withoutFirstLetter: number;
                        } | null;
                    };
                };
            };
        };
    };
    ComposeController_compose: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        queued: number;
                        skipped: {
                            id: string;
                            /** @enum {string} */
                            reason: "NO_FIRST_LETTER" | "CONTACT_CAP" | "OUTSIDE_HOURS" | "NO_EMAIL" | "NO_ADDRESS" | "INDIVIDUAL" | "NOT_SETTLED" | "CASE_CLOSED" | "FIRM_INCOMPLETE" | "NOT_AVAILABLE" | "UNKNOWN_RECIPIENT" | "CASE_DISPUTED" | "CASE_ON_HOLD" | "DEBTOR_INSOLVENT" | "PLAN_RESPECTED" | "PROMISE_PENDING" | "SERVICE_NOT_READY" | "NO_NEXT_REMINDER" | "REMINDER_PENDING" | "TOO_SOON" | "LEVEL_CHANGED" | "NO_NEXT_INSTALLMENT" | "INSTALLMENT_CHANGED" | "NO_PLAN_PROPOSED" | "ADDRESS_TO_CHECK" | "NOTHING_DUE";
                        }[];
                    };
                };
            };
        };
    };
    ComposeController_preview: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        html: string | null;
                        refusal: (("NO_FIRST_LETTER" | "CONTACT_CAP" | "OUTSIDE_HOURS" | "NO_EMAIL" | "NO_ADDRESS" | "INDIVIDUAL" | "NOT_SETTLED" | "CASE_CLOSED" | "FIRM_INCOMPLETE" | "NOT_AVAILABLE" | "UNKNOWN_RECIPIENT" | "CASE_DISPUTED" | "CASE_ON_HOLD" | "DEBTOR_INSOLVENT" | "PLAN_RESPECTED" | "PROMISE_PENDING" | "SERVICE_NOT_READY" | "NO_NEXT_REMINDER" | "REMINDER_PENDING" | "TOO_SOON" | "LEVEL_CHANGED" | "NO_NEXT_INSTALLMENT" | "INSTALLMENT_CHANGED" | "NO_PLAN_PROPOSED" | "ADDRESS_TO_CHECK" | "NOTHING_DUE") | "UNREADABLE_MESSAGE") | null;
                        amount: number | null;
                    };
                };
            };
        };
    };
    ComposeController_email: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        subject: string | null;
                        html: string | null;
                        text: string | null;
                        refusal: (("NO_FIRST_LETTER" | "CONTACT_CAP" | "OUTSIDE_HOURS" | "NO_EMAIL" | "NO_ADDRESS" | "INDIVIDUAL" | "NOT_SETTLED" | "CASE_CLOSED" | "FIRM_INCOMPLETE" | "NOT_AVAILABLE" | "UNKNOWN_RECIPIENT" | "CASE_DISPUTED" | "CASE_ON_HOLD" | "DEBTOR_INSOLVENT" | "PLAN_RESPECTED" | "PROMISE_PENDING" | "SERVICE_NOT_READY" | "NO_NEXT_REMINDER" | "REMINDER_PENDING" | "TOO_SOON" | "LEVEL_CHANGED" | "NO_NEXT_INSTALLMENT" | "INSTALLMENT_CHANGED" | "NO_PLAN_PROPOSED" | "ADDRESS_TO_CHECK" | "NOTHING_DUE") | "UNREADABLE_MESSAGE") | null;
                    };
                };
            };
        };
    };
    ComposeController_recipients: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            caseId: string;
                            name: string;
                            contact: string;
                            address: string[];
                            creditor: string;
                            reference: string;
                            isIndividual: boolean;
                            settled: boolean;
                            /** Format: date */
                            lastReminder: string | null;
                            lastSending: {
                                /** @enum {string} */
                                channel: "EMAIL" | "LETTER" | "REGISTERED_LETTER";
                                /** Format: date */
                                on: string;
                                /** Format: date */
                                freeOn: string | null;
                            } | null;
                            firstLetter: {
                                reference: string;
                                /** Format: date */
                                date: string;
                            } | null;
                            interest: number;
                            invoices: {
                                number: string;
                                /** Format: date */
                                due: string;
                                amount: number;
                            }[];
                            register: {
                                /** @enum {string} */
                                kind: "COMPANY" | "SOLE_TRADER";
                                siret: string;
                            } | null;
                        }[];
                    };
                };
            };
        };
    };
    ComposeController_draft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    HooksController_resendEvent: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    HooksController_letterEvent: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    HooksController_smsReply: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    SiteController_read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        name: string | null;
                        phone: string | null;
                        address: string | null;
                        siren: string | null;
                        vat: string | null;
                        legalForm: string | null;
                        rcs: string | null;
                        publisher: string | null;
                        host: string | null;
                        hostAddress: string | null;
                        hostPhone: string | null;
                        email: string | null;
                        insurance: string | null;
                        mediator: string | null;
                        retention: string | null;
                        form: boolean;
                    };
                };
            };
        };
    };
    SiteController_contact: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    LitigationController_open: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    LitigationController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        cases: {
                            id: string;
                            caseId: string;
                            stage: number;
                            /** Format: date */
                            stageSince: string;
                            debtor: string;
                            identifier: string;
                            creditorId: string;
                            creditor: string;
                            amount: number;
                            balance: number;
                            court: string;
                            partnerName: string;
                            /** @enum {string} */
                            consent: "NOT_NEEDED" | "WAITING" | "RECEIVED";
                            events: {
                                title: string;
                                /** Format: date */
                                date: string;
                                who: string;
                            }[];
                            version: number;
                            canAct: boolean;
                        }[];
                        stageTotals: {
                            count: number;
                            amount: number;
                        }[];
                        stats: {
                            amount: number;
                            count: number;
                            titles: number;
                            waiting: number;
                        };
                    };
                };
            };
        };
    };
    LitigationController_describe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    LitigationController_advance: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    LitigationController_consent: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DepositsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            creditorId: string;
                            creditor: string;
                            debtor: string;
                            identifier: string;
                            address: string;
                            email: string;
                            phone: string;
                            otherEmails: string[];
                            otherPhones: string[];
                            invoices: {
                                number: string;
                                /** Format: date */
                                issuedOn: string;
                                /** Format: date */
                                dueOn: string;
                                amount: number;
                            }[];
                            total: number;
                            files: number;
                            /** Format: date */
                            depositedOn: string;
                        }[];
                        count: number;
                    };
                };
            };
        };
    };
    DepositsController_accept: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        caseId: string;
                    };
                };
            };
        };
    };
    DepositsController_refuse: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    StaffImportsController_read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        lines: number;
                        valid: number;
                        total: number;
                        /** @default 0 */
                        contacts: number;
                        errors: {
                            line: number;
                            message: string;
                        }[];
                        headers?: string[];
                        missing?: ("debiteur" | "siret" | "email" | "telephone" | "adresse" | "code_postal" | "ville" | "numero_facture" | "date_emission" | "date_echeance" | "montant_ttc")[];
                        aiColumns?: boolean;
                    };
                };
            };
        };
    };
    StaffImportsController_columns: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        lines: number;
                        valid: number;
                        total: number;
                        /** @default 0 */
                        contacts: number;
                        errors: {
                            line: number;
                            message: string;
                        }[];
                        headers?: string[];
                        missing?: ("debiteur" | "siret" | "email" | "telephone" | "adresse" | "code_postal" | "ville" | "numero_facture" | "date_emission" | "date_echeance" | "montant_ttc")[];
                        aiColumns?: boolean;
                    };
                };
            };
        };
    };
    StaffImportsController_proposal: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        proposal: {
                            id: string;
                            /** Format: date-time */
                            at: string;
                            /** @enum {string} */
                            outcome: "SUGGESTED" | "REFUSED_BY_GUARD" | "FAILED" | "OVER_BUDGET";
                            /** @enum {string} */
                            decision: "PENDING" | "ACCEPTED" | "MODIFIED" | "IGNORED" | "REPORTED";
                            columns: {
                                [key: string]: string | null;
                            } | null;
                        } | null;
                    };
                };
            };
        };
    };
    StaffImportsController_askColumns: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    StaffImportsController_decide: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    StaffImportsController_confirm: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        created: number;
                        pending: number;
                    };
                };
            };
        };
    };
    RemittancesController_askStatement: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    RemittancesController_statementFile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Le relevé de la période, en PDF. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    RemittancesController_draft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: date */
                        until: string;
                        rows: {
                            creditorId: string;
                            creditor: string;
                            /** @enum {string} */
                            state: "READY" | "BELOW_MINIMUM" | "NO_ACCOUNT" | "NO_MANDATE" | "RETAINED" | "PAID";
                            payments: number;
                            collected: number;
                            feesNet: number;
                            feesVat: number;
                            feesGross: number;
                            credits: number;
                            clawbacks: number;
                            toPay: number;
                            accountId: string | null;
                            account: string | null;
                            invoice: string | null;
                            reason: string | null;
                        }[];
                        total: number;
                        transfers: number;
                    };
                };
            };
        };
    };
    RemittancesController_clawbacks: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            creditorId: string;
                            creditor: string;
                            reference: string;
                            cheque: string | null;
                            /** Format: date */
                            bouncedOn: string;
                            amount: number;
                            feeNet: number;
                            feeVat: number;
                            /** Format: date */
                            remittedOn: string;
                            invoiceId: string | null;
                            invoice: string | null;
                            /** Format: date */
                            takenOn: string | null;
                        }[];
                    };
                };
            };
        };
    };
    RemittancesController_draftLines: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        creditorId: string;
                        lines: {
                            /** @enum {string} */
                            kind: "PAYMENT" | "OPENING_FEE";
                            /** Format: date */
                            on: string | null;
                            reference: string;
                            externalReference: string | null;
                            debtor: string | null;
                            /** @enum {string|null} */
                            method: "CHEQUE" | "TRANSFER" | "CARD" | "DIRECT_DEBIT" | "CASH" | "UNSPECIFIED" | null;
                            direct?: boolean;
                            amount: number;
                            feeNet: number;
                            feeVat: number | null;
                        }[];
                    };
                };
            };
        };
    };
    RemittancesController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            /** Format: date */
                            until: string;
                            /** @enum {string} */
                            status: "VALIDATED" | "PAID";
                            total: number;
                            transfers: number;
                            validatedAt: string;
                            validatedBy: string;
                            /** Format: date */
                            paidOn: string | null;
                        }[];
                    };
                };
            };
        };
    };
    RemittancesController_validate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    RemittancesController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        /** Format: date */
                        until: string;
                        /** @enum {string} */
                        status: "VALIDATED" | "PAID";
                        total: number;
                        transfers: number;
                        validatedAt: string;
                        validatedBy: string;
                        /** Format: date */
                        paidOn: string | null;
                        rows: {
                            creditorId: string;
                            creditor: string;
                            /** @enum {string} */
                            state: "READY" | "BELOW_MINIMUM" | "NO_ACCOUNT" | "NO_MANDATE" | "RETAINED" | "PAID";
                            payments: number;
                            collected: number;
                            feesNet: number;
                            feesVat: number;
                            feesGross: number;
                            credits: number;
                            clawbacks: number;
                            toPay: number;
                            accountId: string | null;
                            account: string | null;
                            invoice: string | null;
                            reason: string | null;
                        }[];
                    };
                };
            };
        };
    };
    RemittancesController_lines: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        creditorId: string;
                        lines: {
                            /** @enum {string} */
                            kind: "PAYMENT" | "OPENING_FEE";
                            /** Format: date */
                            on: string | null;
                            reference: string;
                            externalReference: string | null;
                            debtor: string | null;
                            /** @enum {string|null} */
                            method: "CHEQUE" | "TRANSFER" | "CARD" | "DIRECT_DEBIT" | "CASH" | "UNSPECIFIED" | null;
                            direct?: boolean;
                            amount: number;
                            feeNet: number;
                            feeVat: number | null;
                        }[];
                    };
                };
            };
        };
    };
    RemittancesController_paid: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditNotesController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        invoices: {
                            id: string;
                            number: string;
                            /** Format: date */
                            issuedOn: string;
                            client: {
                                id: string;
                                name: string;
                                legalName: string;
                                address: string;
                                siren: string | null;
                                vatNumber: string | null;
                            };
                            net: number;
                            vat: number;
                            gross: number;
                            left: number;
                            /** Format: date */
                            settledOn: string | null;
                            credited: number;
                            lines: {
                                id: string;
                                label: string;
                                net: number;
                                vat: number;
                                leftNet: number;
                                leftVat: number;
                            }[];
                        }[];
                        items: {
                            id: string;
                            number: string;
                            /** Format: date */
                            issuedOn: string;
                            client: {
                                id: string;
                                name: string;
                                legalName: string;
                                address: string;
                                siren: string | null;
                                vatNumber: string | null;
                            };
                            invoiceId: string;
                            invoice: string;
                            /** Format: date */
                            invoiceIssuedOn: string;
                            /** @enum {string} */
                            invoiceStatus: "PARTIAL" | "CANCELLED";
                            /** @enum {string} */
                            scope: "PARTIAL" | "TOTAL";
                            net: number;
                            vat: number;
                            gross: number;
                            reason: string;
                            /** @enum {string} */
                            followUp: "NEXT_REMITTANCE" | "TRANSFER" | "DEDUCTED";
                            /** Format: date */
                            remittedOn: string | null;
                        }[];
                        drafts: {
                            id: string;
                            invoiceId: string;
                            invoice: string;
                            client: string;
                            /** @enum {string} */
                            scope: "PARTIAL" | "TOTAL";
                            lines: {
                                lineId: string;
                                net: number;
                            }[];
                            reason: string;
                            /** @enum {string|null} */
                            followUp: "NEXT_REMITTANCE" | "TRANSFER" | "DEDUCTED" | null;
                            templateId: string | null;
                            updatedAt: string;
                        }[];
                        nextNumber: string;
                        /** Format: date */
                        nextRemittance: string | null;
                        firm: {
                            name: string;
                            address: string;
                            phone: string;
                            email: string;
                            siren: string;
                            vat: string;
                            rcs: string;
                        };
                    };
                };
            };
        };
    };
    CreditNotesController_issue: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        number: string;
                    };
                };
            };
        };
    };
    CreditNotesController_preview: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        html: string;
                        missing: string[];
                    };
                };
            };
        };
    };
    CreditNotesController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    CreditNotesController_change: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditNotesController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    BillingController_read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        firm: {
                            name: string;
                            address: string;
                            phone: string;
                            email: string;
                            siren: string;
                            vat: string;
                            signer: string;
                            legalForm: string;
                            rcs: string;
                            lateRate: string;
                        };
                        clients: {
                            id: string;
                            name: string;
                            legal: string;
                            siren: string;
                            address: string;
                            signer: string;
                        }[];
                        documents: {
                            id: string;
                            /** @enum {string} */
                            type: "INVOICE" | "QUOTE" | "CONTRACT";
                            number: string;
                            client: string;
                            idLine: string;
                            subject: string;
                            /** Format: date */
                            date: string;
                            amount: number | null;
                            duration: string | null;
                            status: string;
                            /** @enum {string} */
                            tone: "success" | "marine" | "warning" | "danger" | "neutral";
                            /** Format: date */
                            dueOn?: string | null;
                            /** Format: date */
                            settledOn?: string | null;
                            left?: number;
                            settleable?: boolean;
                            /** Format: date */
                            validUntil?: string | null;
                            decidable?: boolean;
                            toProspect?: boolean;
                        }[];
                        drafts?: {
                            id: string;
                            /** @enum {string} */
                            type?: "INVOICE" | "QUOTE" | "CONTRACT";
                            templateId: string;
                            clientId: string | null;
                            client: string;
                            prospect?: {
                                name: string;
                                address: string;
                                siren: string | null;
                                signer: string;
                            } | null;
                            lines: {
                                label: string;
                                quantity: number;
                                unitPrice: number;
                            }[];
                            terms?: {
                                id: string;
                                label: string;
                                value: string;
                            }[];
                            amount: number | null;
                            updatedAt: string;
                        }[];
                        nextNumbers: {
                            [key: string]: string;
                        };
                        stats: {
                            label: string;
                            value: string;
                            sub: string;
                            /** @enum {string} */
                            tone?: "default" | "danger" | "warning";
                        }[];
                    };
                };
            };
        };
    };
    BillingController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        number: string | null;
                    };
                };
            };
            /** @description COMMISSION_BY_REMITTANCE, FIRM_INCOMPLETE, CHANGED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    BillingController_statistics: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: date */
                        from: string;
                        /** Format: date */
                        to: string;
                        label: string;
                        inLabel: string;
                        previousLabel: string;
                        invoiced: {
                            net: number;
                            gross: number;
                            count: number;
                            previous: number;
                        };
                        collected: {
                            amount: number;
                            count: number;
                            previous: number;
                        };
                        creditNotes: {
                            net: number;
                            count: number;
                        };
                        due: {
                            amount: number;
                            count: number;
                        };
                        late: {
                            amount: number;
                            count: number;
                        };
                        delay: {
                            days: number | null;
                            count: number;
                        };
                        months: {
                            /** Format: date */
                            month: string;
                            invoiced: number;
                            collected: number;
                        }[];
                        creditors: {
                            id: string;
                            name: string;
                            invoiced: number;
                            collected: number;
                            due: number;
                        }[];
                    };
                };
            };
        };
    };
    BillingController_preview: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        html: string;
                        missing: string[];
                    };
                };
            };
        };
    };
    BillingController_removeDraft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    BillingController_decide: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description CHANGED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    BillingController_settle: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description CHANGED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    BillingController_askPdf: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    BillingController_recipients: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        number: string;
                        fileName: string;
                        contacts: {
                            name: string;
                            email: string;
                            main: boolean;
                        }[];
                    };
                };
            };
        };
    };
    BillingController_pdfFile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La facture ou l’avoir en PDF. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    GdprController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            receivedOn: string;
                            dueOn: string;
                            daysLeft: number;
                            /** @enum {string} */
                            kind: "ACCESS" | "RECTIFICATION" | "OBJECTION" | "ERASURE";
                            debtor: string;
                            caseId: string;
                            origin: string;
                            /** @enum {string} */
                            status: "OPEN" | "ANSWERED" | "REFUSED";
                        }[];
                    };
                };
            };
        };
    };
    GdprController_add: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    GdprController_answer: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    GdprController_export: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        fileName: string;
                        content: unknown;
                    };
                };
            };
        };
    };
    GdprController_erasure: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        cases: number;
                        digest: string;
                        blockers: ("OPEN_CASE" | "PAYMENT_PENDING" | "NOT_REMITTED" | "REQUEST_CLOSED")[];
                        homonyms: number;
                        warning: string | null;
                    };
                };
            };
        };
    };
    GdprController_erase: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DashboardController_read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        scope: "GLOBAL" | "TEAM" | "PERSONAL";
                        /** Format: date */
                        date: string;
                        outstanding: number;
                        debtors: number;
                        invoices: number;
                        depositsWaiting: number | null;
                        overdue30: number;
                        overdue30Sub: string;
                        periods: {
                            week: {
                                note: string;
                                recovered: number;
                                recoveredSub: string;
                                targetRatio: number | null;
                            };
                            month: {
                                note: string;
                                recovered: number;
                                recoveredSub: string;
                                targetRatio: number | null;
                            };
                            year: {
                                note: string;
                                recovered: number;
                                recoveredSub: string;
                                targetRatio: number | null;
                            };
                        };
                        invoicesRecovered: number;
                        invoicesEntrusted: number;
                        dsoDays: number;
                        dsoSub: string;
                        priorities: {
                            id: string;
                            title: string;
                            meta: string;
                            tag: string;
                            /** @enum {string} */
                            tone: "OVERDUE" | "PROMISE" | "REMINDER" | "DISPUTE" | "SETTLED" | "PLAN" | "FORMAL_NOTICE" | "LITIGATION" | "NEW" | "LOST" | "INSOLVENCY" | "UNREACHABLE" | "ON_HOLD";
                            /** @enum {string} */
                            icon: "phone" | "euro" | "check" | "mail" | "alert" | "scale";
                            href: string;
                            cta: string;
                            done: boolean;
                        }[];
                        feed: {
                            id: string;
                            /** @enum {string} */
                            kind: "PAYMENT" | "CALL" | "MESSAGE" | "APPROVAL" | "ALERT" | "SYSTEM";
                            text: string;
                            meta: string;
                            time: string;
                        }[];
                        monthlyTarget: number;
                        months: {
                            label: string;
                            amount: number;
                        }[];
                        aging: {
                            label: string;
                            amount: number;
                            percent: number;
                        }[];
                        creditors: {
                            id: string;
                            name: string;
                            siren: string;
                            sector: string;
                            debtors: number;
                            invoices: number;
                            outstanding: number;
                            recovered: number;
                            rate: number;
                        }[];
                        topDebtors: {
                            id: string;
                            name: string;
                            siret: string;
                            creditor: string;
                            amount: number;
                            daysLate: number;
                            /** @enum {string} */
                            status: "OVERDUE" | "PROMISE" | "REMINDER" | "DISPUTE" | "SETTLED" | "PLAN" | "FORMAL_NOTICE" | "LITIGATION" | "NEW" | "LOST" | "INSOLVENCY" | "UNREACHABLE" | "ON_HOLD";
                            statusLabel: string;
                        }[];
                        team: {
                            id: string;
                            name: string;
                            /** @enum {string} */
                            presence: "available" | "call" | "pause" | "away";
                            calls: number | null;
                            target: number;
                        }[];
                    };
                };
            };
        };
    };
    DashboardController_export: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fichier Excel (ou CSV avec format=csv), sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DashboardController_mark: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ReportsController_read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        scope: "GLOBAL" | "TEAM" | "PERSONAL";
                        periods: {
                            month: {
                                text: string;
                                kpis: {
                                    label: string;
                                    value: string;
                                    delta: string;
                                    /** @enum {string} */
                                    tone: "good" | "bad" | "neutral";
                                    cents?: number;
                                    percent?: number;
                                    change?: {
                                        percent: number;
                                        versus: string;
                                    };
                                }[];
                                bars: {
                                    label: string;
                                    entrusted: number;
                                    recovered: number;
                                }[];
                            };
                            quarter: {
                                text: string;
                                kpis: {
                                    label: string;
                                    value: string;
                                    delta: string;
                                    /** @enum {string} */
                                    tone: "good" | "bad" | "neutral";
                                    cents?: number;
                                    percent?: number;
                                    change?: {
                                        percent: number;
                                        versus: string;
                                    };
                                }[];
                                bars: {
                                    label: string;
                                    entrusted: number;
                                    recovered: number;
                                }[];
                            };
                            year: {
                                text: string;
                                kpis: {
                                    label: string;
                                    value: string;
                                    delta: string;
                                    /** @enum {string} */
                                    tone: "good" | "bad" | "neutral";
                                    cents?: number;
                                    percent?: number;
                                    change?: {
                                        percent: number;
                                        versus: string;
                                    };
                                }[];
                                bars: {
                                    label: string;
                                    entrusted: number;
                                    recovered: number;
                                }[];
                            };
                        };
                        outcomes: {
                            label: string;
                            percent: number;
                            /** @enum {string} */
                            tone: "success" | "teal" | "warning" | "neutral" | "danger";
                        }[];
                        promisesKept: number | null;
                        team: {
                            id: string;
                            name: string;
                            cases: number;
                            overdueReminders: number;
                            kept: number | null;
                            rate: number;
                            periods: {
                                month: {
                                    calls: number;
                                    promises: number;
                                    promisedAmount: number;
                                    reminders: number;
                                    recovered: number;
                                };
                                quarter: {
                                    calls: number;
                                    promises: number;
                                    promisedAmount: number;
                                    reminders: number;
                                    recovered: number;
                                };
                                year: {
                                    calls: number;
                                    promises: number;
                                    promisedAmount: number;
                                    reminders: number;
                                    recovered: number;
                                };
                            };
                        }[];
                        unassigned: {
                            month: number;
                            quarter: number;
                            year: number;
                        };
                        monthlyGoal?: number;
                        scheduled: {
                            id: string;
                            title: string;
                            meta: string;
                            active: boolean;
                            /** @enum {string} */
                            frequency?: "WEEKLY" | "MONTHLY" | "QUARTERLY";
                            recipients?: string[];
                            template?: string | null;
                        }[];
                        scheduledRecipients?: {
                            id: string;
                            name: string;
                            role: string;
                        }[];
                    };
                };
            };
        };
    };
    ReportsController_export: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fichier Excel (ou CSV avec format=csv), sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ReportsController_askPdf: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    ReportsController_pdfFile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Les rapports de la période, en PDF. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ReportsController_comment: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        available: boolean;
                        attempts: number;
                        last: {
                            id: string;
                            /** @enum {string} */
                            outcome: "SUGGESTED" | "REFUSED_BY_GUARD" | "FAILED" | "OVER_BUDGET";
                            paragraphs: string[];
                            /** @enum {string} */
                            decision: "PENDING" | "ACCEPTED" | "IGNORED";
                            made: string;
                        } | null;
                    };
                };
            };
        };
    };
    ReportsController_askComment: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ReportsController_decideComment: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ReportsController_add: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Identifiant du rapport programmé. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description INVALID : destinataire qui ne peut pas recevoir de rapport. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ReportsController_change: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description INVALID : destinataire qui ne peut pas recevoir de rapport. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ReportsController_toggle: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorReportsController_read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        available: boolean;
                        /** @enum {string} */
                        status: "DRAFT" | "SENT";
                        version: number;
                        parts: {
                            synthesis: string;
                            actions: string;
                            attention: string;
                            recommendations: string;
                        };
                        sent: string | null;
                        attempts: number;
                        last: {
                            id: string;
                            /** @enum {string} */
                            outcome: "SUGGESTED" | "REFUSED_BY_GUARD" | "FAILED" | "OVER_BUDGET";
                            parts: {
                                synthesis: string;
                                actions: string;
                                attention: string;
                                recommendations: string;
                            } | null;
                            /** @enum {string} */
                            decision: "PENDING" | "ACCEPTED" | "IGNORED";
                            made: string;
                        } | null;
                    };
                };
            };
        };
    };
    CreditorReportsController_save: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description ALREADY_SENT */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorReportsController_ask: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description AI_OFF, ALREADY_SENT */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorReportsController_decide: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorReportsController_send: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description CHANGED, ALREADY_SENT */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description INVALID : synthèse vide. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ReportTemplatesController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        ai: boolean;
                        templates: {
                            name: string;
                            /** @enum {string} */
                            period: "month" | "quarter" | "year";
                            sections: ("KEY_FIGURES" | "COMMENT" | "AMOUNTS" | "OUTCOMES" | "TEAM" | "AGED_BALANCE" | "PAYMENT_PLANS" | "COMPARISON")[];
                            sheets: ({
                                /** @enum {string} */
                                sheet: "KEY_FIGURES";
                                columns: ("LABEL" | "VALUE" | "DETAIL")[];
                            } | {
                                /** @enum {string} */
                                sheet: "AMOUNTS";
                                columns: ("PERIOD" | "ENTRUSTED" | "RECOVERED" | "RATE")[];
                            } | {
                                /** @enum {string} */
                                sheet: "OUTCOMES";
                                columns: ("OUTCOME" | "SHARE")[];
                            } | {
                                /** @enum {string} */
                                sheet: "TEAM";
                                columns: ("NAME" | "CASES" | "CALLS" | "PROMISES" | "PROMISED" | "KEPT" | "REMINDERS" | "OVERDUE" | "RECOVERED" | "RATE")[];
                            } | {
                                /** @enum {string} */
                                sheet: "AGED_BALANCE";
                                columns: ("BRACKET" | "AMOUNT" | "SHARE")[];
                            } | {
                                /** @enum {string} */
                                sheet: "PAYMENT_PLANS";
                                columns: ("DEBTOR" | "REFERENCE" | "TOTAL" | "PAID" | "REMAINING" | "NEXT_DUE" | "LATE")[];
                            } | {
                                /** @enum {string} */
                                sheet: "COMPARISON";
                                columns: ("LABEL" | "CURRENT" | "PREVIOUS" | "DIFFERENCE" | "CHANGE")[];
                            })[];
                            id: string;
                            updatedBy: string;
                            updated: string;
                            editable: boolean;
                        }[];
                    };
                };
            };
        };
    };
    ReportTemplatesController_add: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
            /** @description TOO_MANY : trente modèles au plus. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ReportTemplatesController_change: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ReportTemplatesController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description IN_USE : un rapport programmé l’utilise. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ReportTemplatesController_ask: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
            /** @description AI_OFF */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ReportTemplatesController_suggestion: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        waiting: boolean;
                        last: {
                            /** @enum {string} */
                            outcome: "SUGGESTED" | "REFUSED_BY_GUARD" | "FAILED" | "OVER_BUDGET";
                            template: {
                                name: string;
                                /** @enum {string} */
                                period: "month" | "quarter" | "year";
                                sections: ("KEY_FIGURES" | "COMMENT" | "AMOUNTS" | "OUTCOMES" | "TEAM" | "AGED_BALANCE" | "PAYMENT_PLANS" | "COMPARISON")[];
                                sheets: ({
                                    /** @enum {string} */
                                    sheet: "KEY_FIGURES";
                                    columns: ("LABEL" | "VALUE" | "DETAIL")[];
                                } | {
                                    /** @enum {string} */
                                    sheet: "AMOUNTS";
                                    columns: ("PERIOD" | "ENTRUSTED" | "RECOVERED" | "RATE")[];
                                } | {
                                    /** @enum {string} */
                                    sheet: "OUTCOMES";
                                    columns: ("OUTCOME" | "SHARE")[];
                                } | {
                                    /** @enum {string} */
                                    sheet: "TEAM";
                                    columns: ("NAME" | "CASES" | "CALLS" | "PROMISES" | "PROMISED" | "KEPT" | "REMINDERS" | "OVERDUE" | "RECOVERED" | "RATE")[];
                                } | {
                                    /** @enum {string} */
                                    sheet: "AGED_BALANCE";
                                    columns: ("BRACKET" | "AMOUNT" | "SHARE")[];
                                } | {
                                    /** @enum {string} */
                                    sheet: "PAYMENT_PLANS";
                                    columns: ("DEBTOR" | "REFERENCE" | "TOTAL" | "PAID" | "REMAINING" | "NEXT_DUE" | "LATE")[];
                                } | {
                                    /** @enum {string} */
                                    sheet: "COMPARISON";
                                    columns: ("LABEL" | "CURRENT" | "PREVIOUS" | "DIFFERENCE" | "CHANGE")[];
                                })[];
                            } | null;
                            unavailable: "CASE_LIST"[];
                            /** @enum {string} */
                            decision: "PENDING" | "ACCEPTED" | "IGNORED";
                            made: string;
                        } | null;
                    };
                };
            };
            /** @description NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ReportTemplatesController_decide: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ActivityController_own: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: date */
                        from: string;
                        /** Format: date */
                        to: string;
                        days: {
                            /** Format: date */
                            day: string;
                            calls: number;
                            reminders: number;
                            messages: number;
                            payments: number;
                        }[];
                        goals: {
                            /** @enum {string} */
                            id: "calls" | "promises" | "cashed";
                            done: number;
                            goal: number;
                            percent: number;
                        }[];
                    };
                };
            };
        };
    };
    ActivityController_member: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: date */
                        from: string;
                        /** Format: date */
                        to: string;
                        days: {
                            /** Format: date */
                            day: string;
                            calls: number;
                            reminders: number;
                            messages: number;
                            payments: number;
                        }[];
                        goals: {
                            /** @enum {string} */
                            id: "calls" | "promises" | "cashed";
                            done: number;
                            goal: number;
                            percent: number;
                        }[];
                    };
                };
            };
        };
    };
    TeamController_read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        agents: {
                            id: string;
                            name: string;
                            roleLabel: string;
                            scope: string;
                            /** @enum {string} */
                            presence: "CALL" | "AVAILABLE" | "PAUSE" | "AWAY";
                            status: string;
                            calls: number;
                            goal: number;
                            reached: number;
                            promises: number;
                            promisedAmount: number;
                            cashed: number;
                            average: string;
                            book: string;
                            kept: number | null;
                            login: string;
                            pause: string;
                            live: string | null;
                            hours: number[];
                        }[];
                        calls: {
                            id: string;
                            time: string;
                            agentId: string;
                            agent: string;
                            caseId: string | null;
                            debtor: string;
                            creditor: string;
                            siret: string;
                            /** @enum {string} */
                            direction: "OUT" | "IN";
                            duration: string;
                            result: string;
                            /** @enum {string} */
                            tone: "success" | "info" | "neutral" | "violet" | "warning" | "danger";
                            /** @enum {string} */
                            recording: "AVAILABLE" | "LIVE" | "NONE";
                            transcript?: boolean;
                        }[];
                        callsTotal: number;
                        alerts: string[];
                        telephony?: boolean;
                        summary?: {
                            promisesKept: number;
                            averageDuration: string;
                        };
                        promises?: boolean;
                        promisesKept?: number | null;
                        cashGoal?: number | null;
                    };
                };
            };
        };
    };
    TeamController_export: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fichier Excel (ou CSV avec format=csv), sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    SecretsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            /** @enum {string} */
                            name: "RESEND_API_KEY" | "RESEND_WEBHOOK_SECRET" | "MYSENDINGBOX_API_KEY" | "MYSENDINGBOX_TEST_API_KEY" | "LAPOSTE_API_KEY" | "S3_ACCESS_KEY" | "S3_SECRET_KEY" | "OVH_API_APP_KEY" | "OVH_API_APP_SECRET" | "OVH_API_CONSUMER_KEY" | "SMSPARTNER_API_KEY" | "COLLECTION_MAILBOX_PASSWORD" | "TCX_API_CLIENT_ID" | "TCX_API_CLIENT_SECRET" | "IA_API_KEY" | "GOCARDLESS_SECRET_ID" | "GOCARDLESS_SECRET_KEY" | "ENRICHMENT_API_KEY" | "SOCIETE_CONTACTS_API_KEY" | "MAILBOX_SECRETS_KEY" | "ACCESS_CODE_KEY" | "LOOKUP_KEY" | "PLAN_SEAL_KEY";
                            internal: boolean;
                            service: string;
                            environment: string;
                            used: string;
                            rotated: string;
                            /** @enum {string} */
                            status: "VALID" | "EXPIRING" | "REVOKE_PENDING" | "REVOKED";
                            test: {
                                /** @enum {string} */
                                outcome: "RUNNING" | "ACCEPTED" | "REFUSED" | "SUBSCRIPTION" | "QUOTA" | "UNKNOWN";
                                at: string;
                            } | null;
                        }[];
                    };
                };
            };
        };
    };
    SecretsController_save: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    SecretsController_renew: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    SecretsController_revoke: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    SecretsController_keep: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    SecretsController_test: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description CHANGED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ServiceAccountsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            name: string;
                            scopes: "STATUS"[];
                            createdBy: string;
                            created: string;
                            renewed: string;
                            used: string;
                        }[];
                    };
                };
            };
        };
    };
    ServiceAccountsController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        token: string;
                    };
                };
            };
        };
    };
    ServiceAccountsController_renew: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        token: string;
                    };
                };
            };
        };
    };
    ServiceAccountsController_revoke: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ApiKeysController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        docsUrl: string;
                        items: {
                            id: string;
                            name: string;
                            createdBy: string;
                            created: string;
                            expires: string;
                            used: string;
                        }[];
                    };
                };
            };
        };
    };
    ApiKeysController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        key: string;
                        expires: string;
                    };
                };
            };
        };
    };
    ApiKeysController_revoke: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    OpenController_account: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Nom du cabinet */
                        firm: string;
                        /** @description Nom donné à la clé */
                        key: string;
                        /**
                         * Format: date
                         * @description Dernier jour de validité de la clé (AAAA-MM-JJ)
                         */
                        expires: string;
                        /** @description Personne qui a créé la clé : la clé lit ce que cette personne lit */
                        owner: string;
                    };
                };
            };
        };
    };
    OpenController_search: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Nombre de dossiers trouvés */
                        total: number;
                        /** @description Page rendue */
                        page: number;
                        /** @description Nombre de pages */
                        pages: number;
                        /** @description Dossiers de la page */
                        items: {
                            /** @description Identifiant du dossier */
                            id: string;
                            /** @description Référence du dossier */
                            reference: string;
                            /** @description Nom du débiteur */
                            debtor: string;
                            /** @description SIRET du débiteur, ou « Particulier » */
                            identifier: string;
                            /** @description Identifiant du créancier */
                            creditorId: string;
                            /** @description Nom du créancier */
                            creditor: string;
                            /**
                             * @description Statut du dossier
                             * @enum {string}
                             */
                            status: "OVERDUE" | "PROMISE" | "REMINDER" | "DISPUTE" | "SETTLED" | "PLAN" | "FORMAL_NOTICE" | "LITIGATION" | "NEW" | "LOST" | "INSOLVENCY" | "UNREACHABLE" | "ON_HOLD";
                            /** @description Statut, tel qu’affiché dans l’espace */
                            statusLabel: string;
                            /** @description Principal restant dû, en centimes d’euro */
                            principalLeft: number;
                            /** @description Jours de retard, ou null si rien n’est échu */
                            daysLate: number | null;
                            /** @description Gestionnaire, ou null */
                            officer: string | null;
                        }[];
                    };
                };
            };
        };
    };
    OpenController_case: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Identifiant du dossier */
                        id: string;
                        /** @description Référence du dossier */
                        reference: string;
                        /** @description Nom du débiteur */
                        debtor: string;
                        /** @description SIRET du débiteur, ou « Particulier » */
                        identifier: string;
                        /** @description Identifiant du créancier */
                        creditorId: string;
                        /** @description Nom du créancier */
                        creditor: string;
                        /**
                         * @description Statut du dossier
                         * @enum {string}
                         */
                        status: "OVERDUE" | "PROMISE" | "REMINDER" | "DISPUTE" | "SETTLED" | "PLAN" | "FORMAL_NOTICE" | "LITIGATION" | "NEW" | "LOST" | "INSOLVENCY" | "UNREACHABLE" | "ON_HOLD";
                        /** @description Statut, tel qu’affiché dans l’espace */
                        statusLabel: string;
                        /** @description Principal restant dû, en centimes d’euro */
                        principalLeft: number;
                        /** @description Jours de retard, ou null si rien n’est échu */
                        daysLate: number | null;
                        /** @description Gestionnaire, ou null */
                        officer: string | null;
                        /** @description Référence chez le créancier */
                        creditorRef: string;
                        /** @description Montants */
                        amounts: {
                            /** @description Principal, en centimes d’euro */
                            principal: number;
                            /** @description Intérêts, en centimes d’euro */
                            interest: number;
                            /** @description Frais, en centimes d’euro */
                            fees: number;
                            /** @description Total, en centimes d’euro */
                            total: number;
                            /** @description Déjà payé, en centimes d’euro */
                            paid: number;
                            /** @description Reste à payer, en centimes d’euro */
                            left: number;
                        };
                        /** @description Factures du dossier, la plus ancienne d’abord */
                        invoices: {
                            /** @description Identifiant de la facture */
                            id: string;
                            /** @description Numéro de la facture */
                            number: string;
                            /**
                             * Format: date
                             * @description Date d’émission (AAAA-MM-JJ)
                             */
                            issued: string;
                            /**
                             * Format: date
                             * @description Échéance (AAAA-MM-JJ)
                             */
                            due: string;
                            /** @description État de la facture */
                            state: string;
                            /** @description Jours de retard */
                            daysLate: number;
                            /** @description Montants */
                            amounts: {
                                /** @description Principal, en centimes d’euro */
                                principal: number;
                                /** @description Intérêts, en centimes d’euro */
                                interest: number;
                                /** @description Frais, en centimes d’euro */
                                fees: number;
                                /** @description Total, en centimes d’euro */
                                total: number;
                                /** @description Déjà payé, en centimes d’euro */
                                paid: number;
                                /** @description Reste à payer, en centimes d’euro */
                                left: number;
                            };
                        }[];
                        /** @description Adresse du dossier dans l’espace */
                        url: string;
                    };
                };
            };
        };
    };
    OpenController_creditorList: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Créanciers */
                        items: {
                            /** @description Identifiant du créancier */
                            id: string;
                            /** @description Nom du créancier */
                            name: string;
                            /** @description SIREN */
                            siren: string;
                            /** @description Nombre de débiteurs */
                            debtors: number;
                            /** @description Nombre de factures impayées */
                            invoices: number;
                            /** @description Encours confié, en centimes d’euro */
                            outstanding: number;
                            /** @description Montant recouvré, en centimes d’euro */
                            recovered: number;
                        }[];
                    };
                };
            };
        };
    };
    OpenController_creditor: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Identifiant du créancier */
                        id: string;
                        /** @description Nom du créancier */
                        name: string;
                        /** @description SIREN */
                        siren: string;
                        /** @description Nombre de débiteurs */
                        debtors: number;
                        /** @description Nombre de factures impayées */
                        invoices: number;
                        /** @description Encours confié, en centimes d’euro */
                        outstanding: number;
                        /** @description Montant recouvré, en centimes d’euro */
                        recovered: number;
                        /**
                         * Format: date
                         * @description Date du mandat (AAAA-MM-JJ)
                         */
                        mandateSince: string;
                        /** @description Adresse du créancier dans l’espace */
                        url: string;
                    };
                };
            };
        };
    };
    OpenController_figures: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /**
                         * Format: date
                         * @description Jour des chiffres (AAAA-MM-JJ)
                         */
                        date: string;
                        /** @description Encours, en centimes d’euro */
                        outstanding: number;
                        /** @description Nombre de débiteurs */
                        debtors: number;
                        /** @description Nombre de factures */
                        invoices: number;
                        /** @description Échu depuis plus de 30 jours, en centimes d’euro */
                        overdue30: number;
                        /** @description Recouvré cette semaine, en centimes d’euro */
                        recoveredWeek: number;
                        /** @description Recouvré ce mois, en centimes d’euro */
                        recoveredMonth: number;
                        /** @description Recouvré cette année, en centimes d’euro */
                        recoveredYear: number;
                    };
                };
            };
        };
    };
    DocsController_page: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Page de la documentation (HTML). */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DocsController_json: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Description des routes ouvertes par une clé d’API (OpenAPI). */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ServiceController_whoami: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        name: string;
                        scopes: "STATUS"[];
                    };
                };
            };
        };
    };
    MailboxesController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            /** Format: email */
                            address: string;
                            holder: string | null;
                            /** @enum {string} */
                            kind: "MEMBER" | "FUNCTION" | "SHARED";
                            usedMb: number;
                            sizeMb: number;
                            /** @enum {string} */
                            connection: "OK" | "PENDING" | "PASSWORD_NEEDED" | "ERROR" | "REMOVING";
                            protected: boolean;
                            /** @enum {string|null} */
                            problem: "ADDRESS_EXISTS" | "REFUSED" | "RIGHTS" | "NOT_FOUND" | "TOO_MANY" | "UNREACHABLE" | null;
                            removing: boolean;
                            removable: boolean;
                            redirections: {
                                id: string;
                                /** Format: email */
                                to: string;
                            }[];
                            autoReply: {
                                text: string;
                                until: string | null;
                            } | null;
                            passwordChangedOn?: string | null;
                            reading?: {
                                lastOn: string | null;
                                /** @enum {string|null} */
                                error: "NO_PASSWORD" | "PASSWORD_REFUSED" | "UNREACHABLE" | "FAILED" | null;
                                late: boolean;
                                skippedOn: string | null;
                            };
                        }[];
                        sizes: number[];
                        holders: {
                            id: string;
                            name: string;
                        }[];
                        requests: {
                            id: string;
                            holder: string;
                            local: string;
                            requestedBy: string;
                            taken?: boolean;
                        }[];
                        history: {
                            id: string;
                            when: string;
                            who: string;
                            onBehalfOf: string | null;
                            what: string;
                        }[];
                    };
                };
            };
        };
    };
    MailboxesController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        password: string;
                    };
                };
            };
        };
    };
    MailboxesController_refuse: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MailboxesController_password: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        password: string;
                    };
                };
            };
        };
    };
    MailboxesController_redirect: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MailboxesController_changeRedirection: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MailboxesController_removeRedirection: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MailboxesController_saveReply: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MailboxesController_removeReply: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    MailboxesController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    EmailsController_inbox: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        drafts: {
                            id: string;
                            to: string;
                            subject: string;
                            text: string;
                            caseId: string | null;
                            recipient?: {
                                name: string;
                                reference: string;
                                siret?: string | null;
                            } | null;
                            creditor?: {
                                id: string;
                                name: string;
                            } | null;
                            updated: string;
                        }[];
                        automatic: {
                            id: string;
                            caseId: string;
                            debtor: string;
                            creditorId: string;
                            creditor: string;
                            subject: string;
                            when: string;
                            /** @enum {string} */
                            status: "PENDING" | "SENT" | "DELIVERED" | "UNCERTAIN" | "FAILED";
                        }[];
                        templates: {
                            id: string;
                            /** @enum {string} */
                            use: "NEW" | "REPLY" | "BOTH";
                            /** @enum {string} */
                            audience: "DEBTOR" | "CREDITOR";
                            name: string;
                            subject: string;
                            text: string;
                        }[];
                        subjectAi: boolean;
                        sender: {
                            name: string;
                            /** Format: email */
                            address: string;
                            roleLabel: string;
                            phone: string;
                            extension: string | null;
                            firmAddress: string;
                            website: string;
                            sentThisHour: number;
                            hourlyQuota: number;
                        };
                        syncedMinutesAgo: number | null;
                        /** Format: date-time */
                        syncedAt: string | null;
                        threads: {
                            id: string;
                            /** @enum {string} */
                            source: "EMAIL" | "DEBTOR_PORTAL";
                            verified: boolean;
                            /** @enum {string} */
                            category: "PAYMENT_PLAN" | "DISPUTE" | "PAYMENT" | "PROMISE" | "BOUNCE" | "OTHER";
                            recategorized: boolean;
                            unread: boolean;
                            from: string;
                            email: string;
                            caseId: string;
                            debtor: string;
                            creditor: string;
                            creditorId: string;
                            reference: string;
                            siren?: string;
                            siret?: string | null;
                            due: number;
                            time: string;
                            date: string;
                            subject: string;
                            body: string;
                            attachment: string | null;
                            archived: boolean;
                            canAct?: boolean;
                            replies: {
                                id: string;
                                text: string;
                                /** @enum {string} */
                                status: "SENT" | "FAILED";
                                when: string;
                            }[];
                            ai: {
                                summary: string;
                                facts: {
                                    k: string;
                                    v: string;
                                }[];
                                actions: string[];
                                draft: string | null;
                                categoryProposed?: boolean;
                                draftable?: boolean;
                            } | null;
                        }[];
                        total: number;
                        folders: {
                            inbox: number;
                            drafts: number;
                            automatic: number;
                        };
                        stats: {
                            unread: number;
                            todo: number;
                            delay: string;
                            automatic: number;
                        };
                    };
                };
            };
        };
    };
    EmailsController_search: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        threads: {
                            id: string;
                            /** @enum {string} */
                            source: "EMAIL" | "DEBTOR_PORTAL";
                            verified: boolean;
                            /** @enum {string} */
                            category: "PAYMENT_PLAN" | "DISPUTE" | "PAYMENT" | "PROMISE" | "BOUNCE" | "OTHER";
                            recategorized: boolean;
                            unread: boolean;
                            from: string;
                            email: string;
                            caseId: string;
                            debtor: string;
                            creditor: string;
                            creditorId: string;
                            reference: string;
                            siren?: string;
                            siret?: string | null;
                            due: number;
                            time: string;
                            date: string;
                            subject: string;
                            body: string;
                            attachment: string | null;
                            archived: boolean;
                            canAct?: boolean;
                            replies: {
                                id: string;
                                text: string;
                                /** @enum {string} */
                                status: "SENT" | "FAILED";
                                when: string;
                            }[];
                            ai: {
                                summary: string;
                                facts: {
                                    k: string;
                                    v: string;
                                }[];
                                actions: string[];
                                draft: string | null;
                                categoryProposed?: boolean;
                                draftable?: boolean;
                            } | null;
                        }[];
                        automatic: {
                            id: string;
                            caseId: string;
                            debtor: string;
                            creditorId: string;
                            creditor: string;
                            subject: string;
                            when: string;
                            /** @enum {string} */
                            status: "PENDING" | "SENT" | "DELIVERED" | "UNCERTAIN" | "FAILED";
                        }[];
                        more: boolean;
                    };
                };
            };
        };
    };
    EmailsController_refresh: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        queued: boolean;
                    };
                };
            };
        };
    };
    EmailsController_saveDraft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    EmailsController_removeDraft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    EmailsController_send: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    EmailsController_askSubject: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    EmailsController_subject: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        waiting: boolean;
                        last: {
                            /** @enum {string} */
                            outcome: "SUGGESTED" | "REFUSED_BY_GUARD" | "FAILED" | "OVER_BUDGET";
                            text: string | null;
                        } | null;
                    };
                };
            };
        };
    };
    EmailsController_recipients: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** @enum {string} */
                            kind: "DEBTOR" | "CREDITOR";
                            email: string;
                            name: string | null;
                            label: string;
                            caseId: string | null;
                            reference: string | null;
                            siret?: string | null;
                            creditorId: string;
                        }[];
                        withheld: number;
                    };
                };
            };
        };
    };
    EmailsController_read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    EmailsController_archive: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    EmailsController_category: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    EmailsController_matches: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        linkable: boolean;
                        items: {
                            caseId: string;
                            debtor: string;
                            creditor: string;
                            reference: string;
                            siret: string | null;
                            invoices: string[];
                            byReference: boolean;
                            bySiren: boolean;
                            byAddress: boolean;
                        }[];
                    };
                };
            };
        };
    };
    EmailsController_link: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    EmailsController_aiDraft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    EmailsController_reply: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    EmailsController_forwardRecipients: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            name: string;
                            address: string;
                        }[];
                    };
                };
            };
        };
    };
    EmailsController_forward: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    SmsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        threads: {
                            id: string;
                            linked: boolean;
                            stopped: boolean;
                            caseId: string | null;
                            name: string;
                            contact: string;
                            phone: string;
                            creditor: string;
                            creditorId: string | null;
                            due: number | null;
                            late: string;
                            /** @enum {string|null} */
                            status: "OVERDUE" | "PROMISE" | "REMINDER" | "SETTLED" | null;
                            time: string;
                            unread: number;
                            canAct?: boolean;
                            canLift?: boolean;
                            next: string;
                            messages: {
                                id: string;
                                /** @enum {string} */
                                direction: "IN" | "OUT";
                                text: string;
                                meta: string;
                                automatic: string | null;
                                failed: boolean;
                            }[];
                            ai?: {
                                draft: string | null;
                                draftable: boolean;
                            } | null;
                        }[];
                        total: number;
                        portalLink: string;
                        stopNotice: string;
                        stats: {
                            sent: number;
                            delivered: number;
                            answerRate: number;
                            stops: number;
                            stopRate: number;
                        } | null;
                    };
                };
            };
        };
    };
    SmsController_templates: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            name: string;
                            text: string;
                        }[];
                    };
                };
            };
        };
    };
    SmsController_read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    SmsController_send: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    SmsController_aiDraft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    SmsController_link: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    SmsController_liftStop: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    SettingsController_hub: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        canEdit: boolean;
                        groups: {
                            label: string;
                            tiles: {
                                id: string;
                                title: string;
                                description: string;
                                icon: string;
                                status: string;
                                /** @enum {string} */
                                statusTone: "neutral" | "info" | "success" | "warning" | "danger" | "teal" | "violet" | "marine" | "or";
                            }[];
                        }[];
                    };
                };
            };
        };
    };
    SettingsController_section: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        version: number;
                        canEdit: boolean;
                        blocks: {
                            id: string;
                            title: string;
                            description: string;
                            fields: {
                                id: string;
                                /** @enum {string} */
                                kind: "text" | "select" | "switch" | "value";
                                label: string;
                                description: string;
                                value: string;
                                checked: boolean;
                                options: string[];
                                locked: boolean;
                                status: string | null;
                                /** @enum {string} */
                                statusTone: "neutral" | "info" | "success" | "warning" | "danger" | "teal" | "violet" | "marine" | "or";
                            }[];
                        }[];
                        tables: {
                            id: string;
                            title: string;
                            description: string;
                            columns: string[];
                            rows: (string | {
                                text: string;
                                /** @enum {string} */
                                tone: "neutral" | "info" | "success" | "warning" | "danger" | "teal" | "violet" | "marine" | "or";
                            })[][];
                        }[];
                        notes: string[];
                    };
                };
            };
        };
    };
    SettingsController_save: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    StaffLegalNoticeController_read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        name: string | null;
                        address: string | null;
                        siren: string | null;
                        vat: string | null;
                        legalForm: string | null;
                        rcs: string | null;
                        publisher: string | null;
                        host: string | null;
                        hostAddress: string | null;
                        hostPhone: string | null;
                    };
                };
            };
        };
    };
    PartnerLegalNoticeController_read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        name: string | null;
                        address: string | null;
                        siren: string | null;
                        vat: string | null;
                        legalForm: string | null;
                        rcs: string | null;
                        publisher: string | null;
                        host: string | null;
                        hostAddress: string | null;
                        hostPhone: string | null;
                    };
                };
            };
        };
    };
    DebtorLegalNoticeController_read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        name: string | null;
                        address: string | null;
                        siren: string | null;
                        vat: string | null;
                        legalForm: string | null;
                        rcs: string | null;
                        publisher: string | null;
                        host: string | null;
                        hostAddress: string | null;
                        hostPhone: string | null;
                    };
                };
            };
        };
    };
    AccountingController_commissions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: date */
                        switchOn: string | null;
                        drafts: {
                            id: string;
                            creditorId: string;
                            creditor: string;
                            /** Format: date */
                            coversUntil: string;
                            preparedAt: string;
                            lines: {
                                id: string;
                                /** @enum {string} */
                                kind: "COMMISSION" | "CLAWBACK";
                                caseId: string;
                                reference: string;
                                debtor: string | null;
                                /** Format: date */
                                paidOn: string;
                                amount: number;
                                rateBp: number;
                                commission: number;
                                live: boolean;
                            }[];
                            net: number;
                            vat: number;
                            gross: number;
                            count: number;
                        }[];
                        issued: {
                            id: string;
                            number: string;
                            creditor: string;
                            /** Format: date */
                            issuedOn: string;
                            gross: number;
                            lines: number;
                        }[];
                    };
                };
            };
        };
    };
    AccountingController_issue: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        number: string;
                    };
                };
            };
            /** @description CHANGED, FIRM_INCOMPLETE, NOTHING_TO_INVOICE */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountingController_switchState: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: date */
                        switchOn: string | null;
                        setAt: string | null;
                        setBy: string | null;
                        /** Format: date */
                        earliest: string | null;
                        /** Format: date */
                        latest: string | null;
                        invoiced: boolean;
                        canChange: boolean;
                    };
                };
            };
        };
    };
    AccountingController_setSwitch: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description CHANGED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountingController_bank: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        connection: {
                            id: string;
                            /** @enum {string} */
                            provider: "GOCARDLESS" | "SIMULATED";
                            institution: string;
                            /** @enum {string} */
                            status: "PENDING" | "ACTIVE" | "EXPIRED" | "REVOKED" | "FAILED";
                            link: string | null;
                            /** Format: date */
                            consentUntil: string | null;
                            lastSyncedAt: string | null;
                            failure: string | null;
                        } | null;
                        /** @enum {string} */
                        provider: "GOCARDLESS" | "SIMULATED";
                        /** @enum {string} */
                        matching: "OFF" | "PROPOSALS" | "AUTO";
                        demo: boolean;
                        imports: number;
                        transactions: {
                            id: string;
                            /** Format: date */
                            bookedOn: string;
                            amount: number;
                            counterparty: string;
                            text: string;
                            /** @enum {string} */
                            source: "FEED" | "FILE";
                            /** @enum {string} */
                            status: "TO_MATCH" | "PENDING" | "MATCHED" | "OUT_OF_SCOPE";
                            version: number;
                            failure: string | null;
                            match: {
                                caseId: string;
                                reference: string;
                                debtor: string | null;
                                /** @enum {string} */
                                kind: "AUTO" | "MANUAL";
                                /** @enum {string} */
                                mode: "RECONCILE" | "RECORD";
                                applyAfter: string | null;
                                decidedBy: string | null;
                                canAct: boolean;
                            } | null;
                            proposals: {
                                caseId: string;
                                reference: string;
                                debtor: string;
                                creditor: string;
                                score: number;
                                reasons: ("REFERENCE" | "TRANSFER" | "INSTALLMENT" | "IBAN" | "NAME")[];
                                /** @enum {string} */
                                mode: "RECONCILE" | "RECORD";
                                canAct: boolean;
                            }[];
                        }[];
                    };
                };
            };
        };
    };
    AccountingController_connect: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description CHANGED: a connection is already in force */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountingController_disconnect: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountingController_importStatement: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        added: number;
                        duplicates: number;
                    };
                };
            };
            /** @description STATEMENT_OTHER_ACCOUNT (409); STATEMENT_UNREADABLE, STATEMENT_TOO_LONG (422) */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountingController_match: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        applyAfter: string;
                    };
                };
            };
            /** @description CHANGED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountingController_undo: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountingController_outOfScope: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountingController_restore: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountingController_transactions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            /** Format: date */
                            bookedOn: string;
                            amount: number;
                            counterparty: string;
                            text: string;
                            /** @enum {string} */
                            source: "FEED" | "FILE";
                            /** @enum {string} */
                            status: "TO_MATCH" | "PENDING" | "MATCHED" | "OUT_OF_SCOPE";
                            version: number;
                            failure: string | null;
                            /** @enum {string|null} */
                            kind: "AUTO" | "MANUAL" | null;
                            /** @enum {string|null} */
                            mode: "RECONCILE" | "RECORD" | null;
                            /** @enum {string|null} */
                            rule: "INVOICE_NUMBER" | "KNOWN_PAYER" | "CASE_REFERENCE" | "PROPOSAL" | "MANUAL" | null;
                            invoiceIds: string[];
                            applyAfter: string | null;
                            decidedAt: string | null;
                            decidedBy: string | null;
                            caseId: string | null;
                            reference: string | null;
                            debtor: string | null;
                        }[];
                    };
                };
            };
        };
    };
    AccountingController_unpaid: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            caseId: string;
                            caseReference: string;
                            number: string;
                            reference: string;
                            debtor: string;
                            creditor: string;
                            /** Format: date */
                            issuedOn: string;
                            /** Format: date */
                            dueOn: string;
                            principal: number;
                            left: number;
                            daysLate: number;
                        }[];
                        left: number;
                    };
                };
            };
        };
    };
    AccountingController_proposals: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        matching: "OFF" | "PROPOSALS" | "AUTO";
                        tolerance: number;
                        credits: {
                            id: string;
                            /** Format: date */
                            bookedOn: string;
                            amount: number;
                            counterparty: string;
                            text: string;
                            version: number;
                            /** @enum {string} */
                            status: "PROPOSED" | "UNIDENTIFIED";
                            proposals: {
                                caseId: string;
                                caseReference: string;
                                debtor: string;
                                creditor: string;
                                invoices: {
                                    id: string;
                                    number: string;
                                    reference: string;
                                    /** Format: date */
                                    dueOn: string;
                                    left: number;
                                }[];
                                /** @enum {string} */
                                rule: "INVOICE_NUMBER" | "KNOWN_PAYER" | "CASE_REFERENCE" | "PROPOSAL" | "MANUAL";
                                /** @enum {string} */
                                reason: "EXACT" | "SEVERAL_INVOICES" | "GAP" | "PARTIAL";
                                gap: number;
                                sure: boolean;
                                /** @enum {string} */
                                mode: "RECONCILE" | "RECORD";
                                canAct: boolean;
                            }[];
                        }[];
                    };
                };
            };
        };
    };
    AccountingController_accept: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        applyAfter: string;
                    };
                };
            };
            /** @description CHANGED, BANK_MATCHING_OFF */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountingController_reject: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description CHANGED, BANK_MATCHING_OFF */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountingController_sync: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        queued: boolean;
                    };
                };
            };
            /** @description BANK_MATCHING_OFF */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    AccountingController_exportReconciliation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fichier CSV (ou Excel avec format=xlsx), sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description BANK_MATCHING_OFF */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ServicesStatusController_status: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: date-time */
                        checkedAt: string;
                        services: {
                            /** @enum {string} */
                            id: "APP" | "EMAILS" | "MAILBOXES" | "SMS" | "TELEPHONY" | "LETTERS" | "AI" | "ANTIVIRUS";
                            /** @enum {string} */
                            state: "OPERATIONAL" | "SIMULATED" | "NOT_CONFIGURED" | "INCIDENT" | "OFF";
                            /** @enum {string|null} */
                            reason: "TEST_SERVER" | "NOT_IN_PRODUCTION" | "DIRECTOR_CHOICE" | "SIMULATED_ANSWERS" | "NO_KEY" | "NO_ADDRESS" | "NO_API_LICENCE" | "SETTINGS_INCOMPLETE" | "TASKS_WAITING" | "KEY_REFUSED" | "PROVIDER_BUSY" | "PROVIDER_FAILING" | "MAILBOX_FAILED" | "MAILBOX_NOT_READ" | "TELEPHONY_SILENT" | "FILES_WAITING" | "ANTIVIRUS_SILENT" | "TURNED_OFF" | "MONTH_LIMIT" | null;
                        }[];
                    };
                };
            };
        };
    };
    FirmSignatureController_view: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        canChoose: boolean;
                        directors: {
                            id: string;
                            name: string;
                            image: boolean;
                        }[];
                        signer: {
                            id: string;
                            name: string;
                            image: boolean;
                            chosen: boolean;
                        } | null;
                        own: {
                            shown: {
                                /** Format: date */
                                on: string;
                                size: string;
                            } | null;
                            latest: {
                                /** Format: date */
                                on: string;
                                /** @enum {string} */
                                status: "PENDING" | "INFECTED" | "FAILED";
                            } | null;
                        } | null;
                    };
                };
            };
        };
    };
    FirmSignatureController_choose: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    FirmSignatureController_upload: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    FirmSignatureController_withdraw: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        initials: string;
                        name: string;
                        sector: string;
                        siren: string;
                        debtors: number;
                        invoices: number;
                        outstanding: number;
                        recovered: number;
                        rate: number;
                        fee: string;
                        owner: string;
                        /** @enum {string} */
                        status: "ACTIVE" | "RENEWAL";
                        statusLabel: string;
                    }[];
                };
            };
        };
    };
    CreditorsController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    CreditorsController_figures: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        year: number;
                        activeMandates: number;
                        recoveryRate: number | null;
                        meanFeeBp: number | null;
                    };
                };
            };
        };
    };
    CreditorsController_choices: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        managers: {
                            id: string;
                            name: string;
                        }[];
                        /** @enum {string} */
                        bankAccess: "EDIT" | "NONE";
                        defaults: {
                            amicableRateBp: number;
                        };
                    };
                };
            };
        };
    };
    CreditorsController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        initials: string;
                        name: string;
                        sector: string;
                        siren: string;
                        debtors: number;
                        invoices: number;
                        outstanding: number;
                        recovered: number;
                        rate: number;
                        fee: string;
                        owner: string;
                        /** @enum {string} */
                        status: "ACTIVE" | "RENEWAL";
                        statusLabel: string;
                        /** Format: date */
                        mandateSince: string;
                        ownerName: string;
                        totalDebtors: number;
                        portfolio: {
                            id: string;
                            name: string;
                            reference: string;
                            identifier: string;
                            amount: number;
                            daysLate: number;
                            /** @enum {string} */
                            status: "OVERDUE" | "PROMISE" | "REMINDER" | "DISPUTE" | "SETTLED" | "PLAN" | "FORMAL_NOTICE" | "LITIGATION" | "NEW" | "LOST" | "INSOLVENCY" | "UNREACHABLE" | "ON_HOLD";
                            statusLabel: string;
                            invoices: {
                                number: string;
                                reference: string;
                                externalRef: string;
                                /** Format: date */
                                due: string;
                                total: number;
                                left: number;
                                /** @enum {string} */
                                state: "TO_PROCESS" | "IN_PROGRESS" | "PARTIAL" | "SETTLED" | "PROMISE" | "PLAN" | "DUPLICATE_REQUEST" | "DISPUTED" | "CREDITED" | "WRITTEN_OFF";
                            }[];
                        }[];
                        payouts: {
                            id: string;
                            /** Format: date */
                            date: string;
                            collections: number;
                            gross: number;
                            fee: number;
                            net: number;
                        }[];
                        nextPayout: {
                            /** Format: date */
                            date: string;
                            net: number;
                            gross: number;
                            fee: number;
                        };
                        activity: {
                            id: string;
                            who: string;
                            what: string;
                            when: string;
                            /** @enum {string|null} */
                            status: "OVERDUE" | "PROMISE" | "REMINDER" | "DISPUTE" | "SETTLED" | "PLAN" | "FORMAL_NOTICE" | "LITIGATION" | "NEW" | "LOST" | "INSOLVENCY" | "UNREACHABLE" | "ON_HOLD" | null;
                        }[];
                        mandateTerms: {
                            label: string;
                            value: string;
                        }[];
                        mandate: {
                            amicableRateBp: number;
                            litigationRateBp: number;
                            openingFeeCents: number;
                            planMonthsWithoutConsent: 3 | 6 | 12;
                            discountMaxBp: number;
                            litigationNeedsConsent: boolean;
                            deferSmallRemittances: boolean;
                            /** @enum {string} */
                            interestMode: "ECB_PLUS_TEN" | "CONTRACT" | "NONE";
                            contractRateBp: number | null;
                            fixedIndemnity: boolean;
                            reportingDay: number;
                            /** @enum {string} */
                            scenario: "BUSINESS" | "CONSUMER";
                            scenarioId?: string | null;
                            /** Format: date */
                            startsOn: string;
                            /** Format: date */
                            endsOn: string | null;
                            id: string;
                            /** @enum {string} */
                            state: "CURRENT" | "TO_COME" | "ENDED";
                            hasContract: boolean;
                        } | null;
                        /** Format: date */
                        nextMandateOn: string | null;
                        contact: {
                            name: string;
                            title: string;
                            phone: string;
                            email: string | "";
                            portalEnabled: boolean;
                        };
                        company: {
                            siren: string;
                            name: string;
                            active: boolean;
                            /** Format: date */
                            ceasedOn: string | null;
                            /** Format: date */
                            createdOn: string | null;
                            legalCategory: string | null;
                            activity: string | null;
                            workforce: string | null;
                            /** @enum {string|null} */
                            size: "PME" | "ETI" | "GE" | null;
                            siret: string | null;
                            street: string | null;
                            postalCode: string | null;
                            city: string | null;
                            managers: {
                                name: string;
                                role: string;
                            }[];
                            /** Format: date-time */
                            checkedAt: string;
                        } | null;
                    };
                };
            };
        };
    };
    CreditorsController_change: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorsController_file: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        version: number;
                        siren: string;
                        identity: {
                            legalName: string;
                            name: string;
                            sector: string;
                            vatNumber: string;
                            address: string;
                            postalCode: string;
                            city: string;
                            managerId: string | null;
                            portalEnabled: boolean;
                        };
                        contacts: {
                            name: string;
                            title: string;
                            /** Format: email */
                            email: string;
                            phone: string;
                            isMain: boolean;
                        }[];
                        mandates: {
                            amicableRateBp: number;
                            litigationRateBp: number;
                            openingFeeCents: number;
                            planMonthsWithoutConsent: 3 | 6 | 12;
                            discountMaxBp: number;
                            litigationNeedsConsent: boolean;
                            deferSmallRemittances: boolean;
                            /** @enum {string} */
                            interestMode: "ECB_PLUS_TEN" | "CONTRACT" | "NONE";
                            contractRateBp: number | null;
                            fixedIndemnity: boolean;
                            reportingDay: number;
                            /** @enum {string} */
                            scenario: "BUSINESS" | "CONSUMER";
                            scenarioId?: string | null;
                            /** Format: date */
                            startsOn: string;
                            /** Format: date */
                            endsOn: string | null;
                            id: string;
                            /** @enum {string} */
                            state: "CURRENT" | "TO_COME" | "ENDED";
                            hasContract: boolean;
                        }[];
                        openCases: number;
                        updatedBy: string | null;
                        updatedAt: string;
                        /** @enum {string} */
                        bankAccess: "EDIT" | "NONE";
                        bankAccount: {
                            id: string;
                            holder: string;
                            masked: string;
                            bic: string;
                            /** Format: date */
                            since: string;
                            confirmed: {
                                /** Format: date */
                                on: string;
                                with: string;
                            } | null;
                            enteredBy: string;
                            enteredByMe: boolean;
                        } | null;
                    };
                };
            };
        };
    };
    CreditorsController_amend: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorsController_agreement: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        shown: {
                            /** Format: date */
                            on: string;
                            size: string;
                        } | null;
                        latest: {
                            /** Format: date */
                            on: string;
                            /** @enum {string} */
                            status: "PENDING" | "INFECTED" | "FAILED";
                        } | null;
                    };
                };
            };
        };
    };
    CreditorsController_putAgreement: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorsController_agreementFile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La convention signée, sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorsController_replace: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorsController_confirm: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorsController_reveal: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        iban: string;
                    };
                };
            };
        };
    };
    CasesController_search: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            reference: string;
                            name: string;
                            identifier: string;
                            creditorId: string;
                            creditor: string;
                            invoicesLabel: string;
                            amount: number;
                            daysLate: number | null;
                            /** @enum {string} */
                            status: "OVERDUE" | "PROMISE" | "REMINDER" | "DISPUTE" | "SETTLED" | "PLAN" | "FORMAL_NOTICE" | "LITIGATION" | "NEW" | "LOST" | "INSOLVENCY" | "UNREACHABLE" | "ON_HOLD";
                            statusLabel: string;
                            nextAction: string;
                            nextDate: string;
                            officerId: string | null;
                            officer: string | null;
                            canAct: boolean;
                            bodaccScore: number | null;
                            /** @enum {string|null} */
                            bodaccLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | null;
                            companyCeased: boolean;
                            missing: ("SIRET" | "ADDRESS" | "EMAIL" | "PHONE")[];
                        }[];
                        total: number;
                        counts: {
                            [key: string]: number;
                        };
                        stats: {
                            outstanding: number;
                            invoices: number;
                            overdue: number;
                            overdueAmount: number;
                            promises: number;
                            promisesToday: number;
                            recovered: number;
                            targetRatio: number | null;
                        };
                    };
                };
            };
        };
    };
    CasesController_export: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fichier Excel (ou CSV avec format=csv), sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CasesController_exchangeList: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            /** @enum {string} */
                            channel: "EMAIL_IN" | "EMAIL_OUT" | "CALL" | "SMS_IN" | "SMS_OUT" | "LETTER" | "REGISTERED_LETTER" | "PORTAL_IN" | "PORTAL_OUT";
                            title: string;
                            text: string;
                            when: string;
                            /** @enum {string|null} */
                            delivery: "QUEUED" | "SENT" | "UNCERTAIN" | "DELIVERED" | "UNDELIVERED" | "COMPLAINED" | "ACKNOWLEDGED" | "FAILED" | null;
                            acknowledgmentId: string | null;
                            verified: boolean;
                            recording?: boolean;
                            transcript?: boolean;
                            author?: string | null;
                            thread?: {
                                /** @enum {string} */
                                kind: "EMAIL" | "SMS";
                                id: string;
                            } | null;
                            /** @enum {string} */
                            provider?: "RESEND" | "SMSPARTNER" | "MYSENDINGBOX";
                            imported?: boolean;
                            importId?: string;
                            caseId: string;
                            reference: string;
                            siret?: string | null;
                            debtor: string;
                            isIndividual: boolean;
                            creditor: string;
                            date: string;
                            tracking: string | null;
                        }[];
                        total: number;
                        counts: {
                            [key: string]: number;
                        };
                        limited: boolean;
                    };
                };
            };
        };
    };
    CasesController_exportExchanges: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fichier Excel (ou CSV avec format=csv), sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CasesController_choices: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        creditors: {
                            id: string;
                            name: string;
                        }[];
                        officers: {
                            id: string;
                            name: string;
                        }[];
                        mayAssign: boolean;
                    };
                };
            };
        };
    };
    CasesController_check: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        mandate: {
                            id: string;
                            /** Format: date */
                            since: string;
                            /** @enum {string} */
                            scenario: "BUSINESS" | "CONSUMER";
                            scenarioId: string | null;
                            fixedIndemnity: boolean;
                            terms: {
                                label: string;
                                value: string;
                            }[];
                            hasContract: boolean;
                        } | null;
                        known: {
                            name: string;
                            /** @enum {string} */
                            kind: "COMPANY" | "SOLE_TRADER" | "INDIVIDUAL";
                        } | null;
                        /** Format: date */
                        startsOn: string | null;
                        open: {
                            id: string;
                            reference: string;
                            name: string;
                            version: number;
                            officer: string | null;
                            canAct: boolean;
                        } | null;
                        others: {
                            creditor: string;
                            invoices: number;
                        }[];
                    };
                };
            };
        };
    };
    CasesController_assign: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CasesController_previewNotes: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        notes: {
                            line: number;
                            caseId: string;
                            debtor: string;
                            creditor: string;
                            invoice: string;
                            on: string;
                            text: string;
                        }[];
                        already: number;
                        problems: {
                            line: number;
                            invoice: string;
                            /** @enum {string} */
                            reason: "INVOICE_UNKNOWN" | "INVOICE_SHARED" | "CASE_FORGOTTEN" | "DAY_INVALID" | "TEXT_MISSING";
                        }[];
                    };
                };
            };
        };
    };
    CasesController_importNotes: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        imported: number;
                    };
                };
            };
        };
    };
    CasesController_previewReminders: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            /** @enum {string|null} */
                            template: "FRIENDLY" | "FIRM" | null;
                            /** @enum {string|null} */
                            reason: "NO_FIRST_LETTER" | "CONTACT_CAP" | "OUTSIDE_HOURS" | "NO_EMAIL" | "NO_ADDRESS" | "INDIVIDUAL" | "NOT_SETTLED" | "CASE_CLOSED" | "FIRM_INCOMPLETE" | "NOT_AVAILABLE" | "UNKNOWN_RECIPIENT" | "CASE_DISPUTED" | "CASE_ON_HOLD" | "DEBTOR_INSOLVENT" | "PLAN_RESPECTED" | "PROMISE_PENDING" | "SERVICE_NOT_READY" | "NO_NEXT_REMINDER" | "REMINDER_PENDING" | "TOO_SOON" | "LEVEL_CHANGED" | "NO_NEXT_INSTALLMENT" | "INSTALLMENT_CHANGED" | "NO_PLAN_PROPOSED" | "ADDRESS_TO_CHECK" | "NOTHING_DUE" | null;
                        }[];
                    };
                };
            };
        };
    };
    CasesController_remindMany: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        queued: number;
                        skipped: {
                            id: string;
                            /** @enum {string} */
                            reason: "NO_FIRST_LETTER" | "CONTACT_CAP" | "OUTSIDE_HOURS" | "NO_EMAIL" | "NO_ADDRESS" | "INDIVIDUAL" | "NOT_SETTLED" | "CASE_CLOSED" | "FIRM_INCOMPLETE" | "NOT_AVAILABLE" | "UNKNOWN_RECIPIENT" | "CASE_DISPUTED" | "CASE_ON_HOLD" | "DEBTOR_INSOLVENT" | "PLAN_RESPECTED" | "PROMISE_PENDING" | "SERVICE_NOT_READY" | "NO_NEXT_REMINDER" | "REMINDER_PENDING" | "TOO_SOON" | "LEVEL_CHANGED" | "NO_NEXT_INSTALLMENT" | "INSTALLMENT_CHANGED" | "NO_PLAN_PROPOSED" | "ADDRESS_TO_CHECK" | "NOTHING_DUE";
                        }[];
                    };
                };
            };
        };
    };
    CasesController_open: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        reference: string;
                    };
                };
            };
        };
    };
    CasesController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        reference: string;
                        name: string;
                        identifier: string;
                        creditorId: string;
                        creditor: string;
                        invoicesLabel: string;
                        amount: number;
                        daysLate: number | null;
                        /** @enum {string} */
                        status: "OVERDUE" | "PROMISE" | "REMINDER" | "DISPUTE" | "SETTLED" | "PLAN" | "FORMAL_NOTICE" | "LITIGATION" | "NEW" | "LOST" | "INSOLVENCY" | "UNREACHABLE" | "ON_HOLD";
                        statusLabel: string;
                        nextAction: string;
                        nextDate: string;
                        officerId: string | null;
                        officer: string | null;
                        canAct: boolean;
                        bodaccScore: number | null;
                        /** @enum {string|null} */
                        bodaccLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | null;
                        companyCeased: boolean;
                        missing: ("SIRET" | "ADDRESS" | "EMAIL" | "PHONE")[];
                        path: string;
                        creditorRef: string;
                        disputeHeld: boolean;
                        isIndividual: boolean;
                        principal: number;
                        interest: number;
                        fees: number;
                        remindersSent: number;
                        remindersTotal: number;
                        risk: {
                            /** @enum {string} */
                            level: "HIGH" | "MEDIUM" | "LOW";
                            label: string;
                            reason: string;
                        } | null;
                        contacts: {
                            id: string;
                            /** @enum {string} */
                            kind: "PHONE" | "EMAIL";
                            value: string;
                            verified: boolean;
                            label: string;
                            primary: boolean;
                            /** @enum {string} */
                            source: "CALL" | "IMPORT" | "DOCUMENT" | "CREDITOR" | "DIRECTORY";
                        }[];
                        invalidEmails: {
                            id: string;
                            value: string;
                            note: string;
                            /** @enum {string} */
                            cause: "BOUNCE" | "CHECK";
                        }[];
                        mainContact: {
                            name: string;
                            title: string;
                            phone: string;
                            email: string;
                            address: string;
                        };
                        aiSummary: {
                            events: number;
                            updated: string;
                            lines: {
                                k: string;
                                v: string;
                            }[];
                        } | null;
                        invoices: {
                            id: string;
                            number: string;
                            reference: string;
                            /** Format: date */
                            issued: string;
                            /** Format: date */
                            due: string;
                            amount: number;
                            daysLate: number;
                            /** @enum {string} */
                            state: "TO_PROCESS" | "IN_PROGRESS" | "PARTIAL" | "SETTLED" | "PROMISE" | "PLAN" | "DUPLICATE_REQUEST" | "DISPUTED" | "CREDITED" | "WRITTEN_OFF";
                            waived: number;
                            figures: {
                                principal: number;
                                interest: number;
                                fees: number;
                                total: number;
                                paid: number;
                                left: number;
                            };
                        }[];
                        totals: {
                            principal: number;
                            interest: number;
                            fees: number;
                            total: number;
                            paid: number;
                            left: number;
                        };
                        history: {
                            id: string;
                            /** @enum {string} */
                            topic: "REMINDERS" | "CALLS" | "MESSAGES" | "PAYMENTS" | "DOCUMENTS" | "NOTES" | "CASE";
                            title: string;
                            detail: string;
                            date: string;
                            actor: string;
                            onBehalfOf: string | null;
                            /** @enum {string} */
                            tone: "danger" | "info" | "warning" | "success" | "neutral";
                        }[];
                        correctable: {
                            name: string;
                            /** @enum {string} */
                            kind: "COMPANY" | "SOLE_TRADER" | "INDIVIDUAL";
                            hasSiren: boolean;
                            details: {
                                siret: string;
                                address: string;
                                postalCode: string;
                                city: string;
                                contactName: string;
                                contactTitle: string;
                            };
                        } | null;
                        addressCheck: {
                            /** Format: date */
                            since: string;
                            /** @enum {string} */
                            reason: "WRONG_ADDRESS" | "RETURNED";
                            sending: string;
                        } | null;
                        register: {
                            /** @enum {string} */
                            kind: "COMPANY" | "SOLE_TRADER";
                            siret: string;
                        } | null;
                        exchanges: {
                            id: string;
                            /** @enum {string} */
                            channel: "EMAIL_IN" | "EMAIL_OUT" | "CALL" | "SMS_IN" | "SMS_OUT" | "LETTER" | "REGISTERED_LETTER" | "PORTAL_IN" | "PORTAL_OUT";
                            title: string;
                            text: string;
                            when: string;
                            /** @enum {string|null} */
                            delivery: "QUEUED" | "SENT" | "UNCERTAIN" | "DELIVERED" | "UNDELIVERED" | "COMPLAINED" | "ACKNOWLEDGED" | "FAILED" | null;
                            acknowledgmentId: string | null;
                            verified: boolean;
                            recording?: boolean;
                            transcript?: boolean;
                            author?: string | null;
                            thread?: {
                                /** @enum {string} */
                                kind: "EMAIL" | "SMS";
                                id: string;
                            } | null;
                            /** @enum {string} */
                            provider?: "RESEND" | "SMSPARTNER" | "MYSENDINGBOX";
                            imported?: boolean;
                            importId?: string;
                        }[];
                        payments: {
                            id: string;
                            /** @enum {string} */
                            method: "CHEQUE" | "TRANSFER" | "CARD" | "DIRECT_DEBIT" | "CASH" | "UNSPECIFIED";
                            amount: number;
                            /** @enum {string} */
                            status: "RECEIVED" | "DEPOSITED" | "CASHED" | "BOUNCED" | "RECONCILED" | "TO_RECONCILE";
                            /** Format: date */
                            receivedOn: string;
                            /** Format: date */
                            depositedOn: string | null;
                            chequeNumber: string | null;
                            bank: string | null;
                            label: string | null;
                            /** @enum {string} */
                            collectedBy: "FIRM" | "CREDITOR";
                            receiptId: string | null;
                            allocation: {
                                interest: number;
                                principal: number;
                                fees: number;
                            };
                            version: number;
                        }[];
                        proofs: {
                            id: string;
                            /** @enum {string} */
                            kind: "FILING" | "ACKNOWLEDGMENT" | "COPY";
                            title: string;
                            /** @enum {string} */
                            provider: "RESEND" | "SMSPARTNER" | "MYSENDINGBOX";
                            /** Format: date */
                            date: string;
                            tracking: string | null;
                            /** @enum {string} */
                            fileKind: "PDF" | "PNG" | "JPEG";
                            size: string;
                        }[];
                        documentCount: number;
                        mandate: {
                            sector: string;
                            terms: {
                                label: string;
                                value: string;
                            }[];
                        };
                        otherClaims: {
                            creditor: string;
                            invoices: number;
                            amount: number;
                        }[];
                        scenarioName: string;
                        scenario: {
                            label: string;
                            when: string;
                            /** @enum {string} */
                            state: "DONE" | "NEXT" | "TODO";
                        }[];
                        firstLetter: {
                            reference: string;
                            /** Format: date */
                            date: string;
                        } | null;
                        contactLimit: string | null;
                        insolvency: {
                            notice: string;
                            count: number;
                            /** @enum {string} */
                            kind: "ANNOUNCEMENT" | "CORRECTION" | "CANCELLATION";
                            /** @enum {string} */
                            family: "OPENING" | "RULING" | "CLOSURE" | "EXTRACT" | "FILING" | "APPEAL" | "OTHER";
                            /** @enum {string} */
                            nature: "OPENING_SAFEGUARD" | "OPENING_RECOVERY" | "OPENING_LIQUIDATION" | "EXTENSION" | "CONVERSION_RECOVERY" | "CONVERSION_LIQUIDATION" | "RESOLUTION_RECOVERY" | "RESOLUTION_LIQUIDATION" | "PLAN_SAFEGUARD" | "PLAN_RECOVERY" | "PLAN_TRANSFER" | "PLAN_CHANGE" | "END_OF_PROCEDURE" | "CLOSURE_NO_ASSETS" | "CLOSURE_PAID" | "CLAIMS_FILED" | "DISTRIBUTION_FILED" | "PERSONAL_BANKRUPTCY" | "MANAGEMENT_BAN" | "APPEAL_REVERSAL" | "OTHER";
                            /** Format: date */
                            judgedOn: string | null;
                            /** Format: date */
                            publishedOn: string;
                            court: string | null;
                            administrator: string | null;
                            url: string;
                            /** Format: date */
                            claimDeadline: string | null;
                            canLift: boolean;
                        } | null;
                        bodacc: {
                            /** @enum {string} */
                            status: "SCORED" | "PENDING" | "INDIVIDUAL" | "SOLE_TRADER" | "NO_SIREN" | "OFF";
                            score: number | null;
                            /** @enum {string|null} */
                            level: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | null;
                            factors: {
                                /** @enum {string} */
                                factor: "PROCEDURE" | "REMOVAL" | "DISSOLUTION" | "SALE" | "ACCOUNTS" | "CHANGES" | "AGE";
                                points: number;
                                finding: string;
                            }[];
                            /** Format: date-time */
                            checkedAt: string | null;
                            announcements: {
                                id: string;
                                bodaccId: string;
                                /** @enum {string} */
                                kind: "ANNOUNCEMENT" | "CORRECTION" | "CANCELLATION";
                                /** @enum {string} */
                                family: "COLLECTIVE" | "CONCILIATION" | "PROFESSIONAL_RECOVERY" | "CREATION" | "REGISTRATION" | "CHANGE" | "SALE" | "REMOVAL" | "ACCOUNTS" | "OTHER";
                                /** Format: date */
                                publishedOn: string;
                                court: string | null;
                                /** @enum {string|null} */
                                nature: "OPENING_SAFEGUARD" | "OPENING_RECOVERY" | "OPENING_LIQUIDATION" | "EXTENSION" | "CONVERSION_RECOVERY" | "CONVERSION_LIQUIDATION" | "RESOLUTION_RECOVERY" | "RESOLUTION_LIQUIDATION" | "PLAN_SAFEGUARD" | "PLAN_RECOVERY" | "PLAN_TRANSFER" | "PLAN_CHANGE" | "END_OF_PROCEDURE" | "CLOSURE_NO_ASSETS" | "CLOSURE_PAID" | "CLAIMS_FILED" | "DISTRIBUTION_FILED" | "PERSONAL_BANKRUPTCY" | "MANAGEMENT_BAN" | "APPEAL_REVERSAL" | "OTHER" | null;
                                summary: string | null;
                                administrator: string | null;
                                url: string;
                            }[];
                            announcementCount: number;
                            canRefresh: boolean;
                        };
                        company: {
                            siren: string;
                            name: string;
                            active: boolean;
                            /** Format: date */
                            ceasedOn: string | null;
                            /** Format: date */
                            createdOn: string | null;
                            legalCategory: string | null;
                            activity: string | null;
                            workforce: string | null;
                            /** @enum {string|null} */
                            size: "PME" | "ETI" | "GE" | null;
                            siret: string | null;
                            street: string | null;
                            postalCode: string | null;
                            city: string | null;
                            managers: {
                                name: string;
                                role: string;
                            }[];
                            /** Format: date-time */
                            checkedAt: string;
                        } | null;
                        creditorAccounts: number;
                        creditorContact: {
                            id: string;
                            name: string;
                            email: string;
                        } | null;
                        creditorRequests: {
                            id: string;
                            /** @enum {string} */
                            topic: "MISSING_ATTACHMENT" | "PLAN_AGREEMENT" | "OTHER" | "ADDRESS_CHECK";
                            text: string;
                            author: string | null;
                            /** Format: date */
                            askedOn: string;
                            /** @enum {string} */
                            state: "OPEN" | "ANSWERED";
                            /** @enum {string} */
                            channel: "SPACE" | "EMAIL";
                            answer: {
                                text: string;
                                author: string;
                                /** Format: date */
                                on: string;
                                files: number;
                            } | null;
                        }[];
                        creditorRequestAi: boolean;
                        noteAi: boolean;
                    };
                };
            };
        };
    };
    CasesController_addInvoices: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CasesController_changeInvoiceState: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CasesController_accessCode: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        code: string | null;
                        version: number;
                        closed: boolean;
                        identifier: {
                            /** @enum {string} */
                            kind: "SIREN" | "REFERENCE";
                            value: string;
                        } | null;
                        /** Format: uri */
                        portalUrl: string;
                    };
                };
            };
        };
    };
    CasesController_renewAccessCode: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CasesController_addNote: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CasesController_remind: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CasesController_correctDebtor: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CasesController_changeDebtorDetails: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CasesController_confirmAddress: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CasesController_addContact: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CasesController_changeContact: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CaseCommentsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        canWrite: boolean;
                        invoices: {
                            id: string;
                            number: string;
                        }[];
                        items: {
                            id: string;
                            invoiceId: string | null;
                            invoiceNumber: string | null;
                            text: string;
                            author: string;
                            onBehalfOf: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            editedAt: string | null;
                            mine: boolean;
                        }[];
                    };
                };
            };
        };
    };
    CaseCommentsController_add: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Identifiant du commentaire. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CaseCommentsController_change: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CaseCommentsController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorFilesController_ask: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    CreditorFilesController_state: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        status: "PENDING" | "READY" | "FAILED";
                        /** @enum {string|null} */
                        failure: "FIRM_INCOMPLETE" | "CHANGED" | null;
                        documentId: string | null;
                    };
                };
            };
        };
    };
    CaseNoteDraftsController_ask: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
            /** @description AI_OFF, CASE_CLOSED, NO_CONVERSATION */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CaseNoteDraftsController_draft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        waiting: boolean;
                        last: {
                            /** @enum {string} */
                            outcome: "SUGGESTED" | "REFUSED_BY_GUARD" | "FAILED" | "OVER_BUDGET";
                            text: string | null;
                        } | null;
                    };
                };
            };
            /** @description NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorRequestsController_ask: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorRequestsController_askDraft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
            /** @description AI_OFF, CASE_CLOSED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorRequestsController_draft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        waiting: boolean;
                        last: {
                            /** @enum {string} */
                            outcome: "SUGGESTED" | "REFUSED_BY_GUARD" | "FAILED" | "OVER_BUDGET";
                            text: string | null;
                        } | null;
                    };
                };
            };
            /** @description NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CreditorRequestsController_cancel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DisputeLiftController_lift: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CaseHoldController_hold: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CaseHoldController_resume: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PaymentLinksController_send: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    InsolvencyController_lift: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    BodaccController_refresh: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    BodaccController_restore: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CompanyContactsController_read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        state: "OFF" | "NOT_A_COMPANY" | "NEVER" | "READ";
                        /** Format: date-time */
                        checkedAt: string | null;
                        /** @enum {string} */
                        search: "NONE" | "READY" | "RUNNING" | "READ" | "FAILED";
                        /** @enum {string|null} */
                        failure: "KEY" | "SUBSCRIPTION" | "QUOTA" | "PROVIDER" | "SLOW" | null;
                        /** Format: date-time */
                        searchedAt: string | null;
                        emails: string[];
                        phones: string[];
                    };
                };
            };
        };
    };
    CompanyContactsController_ask: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description CONTACTS_OFF, CONTACTS_NOT_APPLICABLE, CASE_CLOSED, CONTACTS_RECENT */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CompanyContactsController_lookFor: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description CONTACTS_OFF, CONTACTS_NOT_APPLICABLE, CASE_CLOSED, CONTACTS_RECENT */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CallsController_queue: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        campaign: string;
                        campaignId: string | null;
                        line: string;
                        extension: string | null;
                        /** Format: uri */
                        pbxUrl: string | null;
                        /** @enum {string} */
                        tcx: "CONNECTED" | "DOWN";
                        /** @enum {string} */
                        licence: "WITH_API" | "WITHOUT_API";
                        aiAfterCall: boolean;
                        targets: {
                            caseId: string;
                            /** @enum {string} */
                            kind: "CALL" | "CALLBACK" | "MISSED" | "PROMISE" | "CAMPAIGN";
                            debtor: string;
                            siret: string;
                            creditor: string;
                            creditorId: string;
                            creditorAccounts: number;
                            planMonths: number;
                            contact: string;
                            role: string;
                            amount: number;
                            daysLate: number;
                            reference: string;
                            reason: string;
                            slot: string;
                            /** @enum {string} */
                            priority: "HIGH" | "MEDIUM" | "NORMAL";
                            coordinates: {
                                id: string;
                                /** @enum {string} */
                                kind: "PHONE" | "EMAIL";
                                label: string;
                                value: string;
                                /** @enum {string} */
                                status: "VERIFIED" | "INVALID" | "UNVERIFIED" | "NEW" | "PENDING";
                                primary: boolean;
                                note: string;
                            }[];
                            coordinateHistory: {
                                when: string;
                                text: string;
                            }[];
                            invoices: {
                                number: string;
                                /** Format: date */
                                due: string;
                                amount: number;
                            }[];
                            note: string;
                            /** @enum {string|null} */
                            doneOutcome: "PROMISE_TO_PAY" | "PAYMENT_PLAN" | "CALLBACK" | "DISPUTE" | "ALREADY_PAID" | "ABSENT" | "NO_ANSWER" | "WRONG_NUMBER" | null;
                            history: {
                                channel: string;
                                text: string;
                                when: string;
                            }[];
                            aiPending: boolean;
                            aiAsked: boolean;
                            ai: {
                                lines: {
                                    who: string;
                                    text: string;
                                }[];
                                chips: string[];
                                summary: string;
                                /** @enum {string} */
                                outcome: "PROMISE_TO_PAY" | "PAYMENT_PLAN" | "CALLBACK" | "DISPUTE" | "ALREADY_PAID" | "ABSENT" | "NO_ANSWER" | "WRONG_NUMBER";
                                facts: {
                                    k: string;
                                    v: string;
                                }[];
                                amount: number | null;
                                /** Format: date */
                                date: string | null;
                                invoices: string[];
                            } | null;
                        }[];
                        active: {
                            caseId: string;
                            seconds: number;
                            announced: boolean;
                            phone: string;
                        } | null;
                        colleagues: {
                            extension: string;
                            name: string;
                            state: string;
                            available: boolean;
                        }[];
                        stats: {
                            calls: number;
                            target: number;
                            reached: number;
                            promises: string;
                            duration: string;
                            corrected: number;
                        };
                        demo: boolean;
                    };
                };
            };
        };
    };
    CallsController_campaignList: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        canManage: boolean;
                        campaigns: {
                            id: string;
                            name: string;
                            minDaysLate: number;
                            minAmount: number | null;
                            creditorId: string | null;
                            creditor: string | null;
                            author: string;
                            created: string;
                        }[];
                        creditors: {
                            id: string;
                            name: string;
                        }[];
                    };
                };
            };
        };
    };
    CallsController_addCampaign: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Identifiant de la campagne. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description FORBIDDEN */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description NAME_TAKEN : une campagne proposée porte déjà ce nom. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description INVALID : créancier inconnu. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CallsController_archiveCampaign: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description NAME_TAKEN : une campagne proposée porte déjà ce nom. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CallsController_incoming: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        call: {
                            caseId: string;
                            name: string;
                            company: string;
                            phone: string;
                            reference: string;
                            siret?: string | null;
                            creditor: string;
                            last: string;
                        } | null;
                    };
                };
            };
        };
    };
    CallsController_takeIncoming: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CallsController_told: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        call: {
                            caseId: string;
                            name: string;
                            company: string;
                            phone: string;
                            reference: string;
                            siret?: string | null;
                            creditor: string;
                            last: string;
                        } | null;
                    };
                };
            };
        };
    };
    CallsController_recording: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description L’enregistrement de l’appel (WAV), sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CallsController_transcript: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        text: string;
                    };
                };
            };
        };
    };
    CallsController_hangup: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CallsController_qualify: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CallsController_unqualify: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CallsController_aiSummary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    CallsController_aiDecision: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PaymentsController_record: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PaymentsController_change: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PlansController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        plans: {
                            id: string;
                            caseId: string;
                            debtor: string;
                            identifier: string;
                            creditorId: string;
                            creditor: string;
                            total: number;
                            /** @enum {string} */
                            state: "ON_TRACK" | "DEFAULT" | "PENDING_MANAGER" | "WAITING_CREDITOR" | "WAITING_DEBTOR" | "DONE" | "CANCELLED" | "EXPIRED";
                            /** @enum {string} */
                            method: "CHEQUE" | "TRANSFER";
                            installments: {
                                number: number;
                                /** Format: date */
                                date: string;
                                amount: number;
                                /** @enum {string} */
                                state: "PAID" | "MISSED" | "UPCOMING";
                            }[];
                            canAct: boolean;
                            canDelete: boolean;
                            signature?: {
                                signedAt: string;
                                signer: string;
                                /** @enum {string} */
                                channel: "SMS" | "EMAIL";
                                signedDocumentId: string | null;
                            } | null;
                            version: number;
                            officerId: string | null;
                            officer: string | null;
                            /** Format: date */
                            replacesOn: string | null;
                            /** Format: date */
                            expiresOn: string | null;
                            /** Format: date */
                            endedOn: string | null;
                            cancelReason: string | null;
                        }[];
                        requests: {
                            id: string;
                            /** @enum {string} */
                            kind: "MANAGER" | "DEBTOR";
                            caseId: string;
                            debtor: string;
                            creditor: string;
                            plan: string;
                            origin: string;
                            flag: string;
                            /** @enum {string} */
                            tone: "warning" | "info" | "danger";
                            /** @enum {string|null} */
                            decision: "APPROVED" | "REFUSED" | null;
                            version: number;
                            canAct: boolean;
                        }[];
                        canValidate: boolean;
                        thresholdMonths: number;
                        days: {
                            tolerance: number;
                            expiry: number;
                            reminder: number;
                        };
                        stats: {
                            active: number;
                            remaining: number;
                            nextMonth: number;
                            nextMonthCount: number;
                            honored: number;
                            defaults: number;
                        };
                        simulation: {
                            caseId: string;
                            debtor: string;
                            creditor: string;
                            balance: number;
                            ownedByDirector: boolean;
                            thresholdMonths: number;
                        } | null;
                    };
                };
            };
        };
    };
    PlansController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        notice: ("SENT" | ("NO_FIRST_LETTER" | "CONTACT_CAP" | "OUTSIDE_HOURS" | "NO_EMAIL" | "NO_ADDRESS" | "INDIVIDUAL" | "NOT_SETTLED" | "CASE_CLOSED" | "FIRM_INCOMPLETE" | "NOT_AVAILABLE" | "UNKNOWN_RECIPIENT" | "CASE_DISPUTED" | "CASE_ON_HOLD" | "DEBTOR_INSOLVENT" | "PLAN_RESPECTED" | "PROMISE_PENDING" | "SERVICE_NOT_READY" | "NO_NEXT_REMINDER" | "REMINDER_PENDING" | "TOO_SOON" | "LEVEL_CHANGED" | "NO_NEXT_INSTALLMENT" | "INSTALLMENT_CHANGED" | "NO_PLAN_PROPOSED" | "ADDRESS_TO_CHECK" | "NOTHING_DUE")) | null;
                    };
                };
            };
        };
    };
    PlansController_export: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fichier Excel (ou CSV avec format=csv), sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PlansController_simulation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        caseId: string;
                        debtor: string;
                        creditor: string;
                        balance: number;
                        ownedByDirector: boolean;
                        thresholdMonths: number;
                    };
                };
            };
        };
    };
    PlansController_revise: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        notice: ("SENT" | ("NO_FIRST_LETTER" | "CONTACT_CAP" | "OUTSIDE_HOURS" | "NO_EMAIL" | "NO_ADDRESS" | "INDIVIDUAL" | "NOT_SETTLED" | "CASE_CLOSED" | "FIRM_INCOMPLETE" | "NOT_AVAILABLE" | "UNKNOWN_RECIPIENT" | "CASE_DISPUTED" | "CASE_ON_HOLD" | "DEBTOR_INSOLVENT" | "PLAN_RESPECTED" | "PROMISE_PENDING" | "SERVICE_NOT_READY" | "NO_NEXT_REMINDER" | "REMINDER_PENDING" | "TOO_SOON" | "LEVEL_CHANGED" | "NO_NEXT_INSTALLMENT" | "INSTALLMENT_CHANGED" | "NO_PLAN_PROPOSED" | "ADDRESS_TO_CHECK" | "NOTHING_DUE")) | null;
                    };
                };
            };
        };
    };
    PlansController_cancel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PlansController_discard: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PlansController_decide: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PlansController_signature: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        planId: string;
                        signer: string;
                        signedAt: string;
                        ip: string | null;
                        userAgent: string;
                        /** @enum {string} */
                        channel: "SMS" | "EMAIL";
                        destination: string;
                        phone: string | null;
                        consentText: string;
                        consentVersion: string;
                        documentSha256: string;
                        seal: string;
                        signedDocumentId: string | null;
                        sealValid: boolean;
                        documentValid: boolean;
                    };
                };
            };
        };
    };
    PlansController_remind: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    InterestRatesController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** @enum {string} */
                            kind: "ECB" | "LEGAL_INDIVIDUAL";
                            /** Format: date */
                            validFrom: string;
                            rateBp: number;
                            enteredBy: string;
                            updatedAt: string;
                        }[];
                        canEdit: boolean;
                    };
                };
            };
        };
    };
    InterestRatesController_save: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    InterestRatesController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DocumentsController_search: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            /** @enum {string} */
                            category: "REMINDER_LETTER" | "FORMAL_NOTICE" | "PAYMENT_PLAN" | "INVOICE" | "EVIDENCE" | "COURT" | "REMITTANCE" | "RECEIPT";
                            name: string;
                            title: string;
                            debtor: string;
                            caseId: string | null;
                            creditor: string;
                            creditorId: string;
                            /** Format: date */
                            date: string;
                            size: string;
                            /** @enum {string} */
                            kind: "PDF" | "DOCX" | "PNG" | "JPEG";
                            /** @enum {string} */
                            state: "TO_FILE" | "SCANNING" | "BLOCKED" | "SHARED" | "RECEIVED";
                            status: string;
                            /** @enum {string} */
                            tone: "info" | "success" | "neutral" | "marine" | "warning";
                            tracking: string;
                            author: string;
                            sealedOriginal?: boolean;
                            auditedReading: boolean;
                            canAct: boolean;
                            containsAccessCode: boolean;
                            /** Format: date */
                            sharedOn: string | null;
                            visibleToDebtor: boolean;
                            /** Format: date */
                            scannedOn: string | null;
                            trash: ("ALLOWED" | ("NOT_SCANNED" | "COMMUNICATED" | "KEPT_AS_PROOF")) | null;
                            creditorFile?: {
                                comments: number;
                            };
                        }[];
                        found: number;
                        page: number;
                        total: number;
                        size: string;
                        counts: {
                            [key: string]: number;
                        };
                    };
                };
            };
        };
    };
    DocumentsController_import: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        /** @enum {string} */
                        status: "ATTACHED" | "TO_FILE";
                    };
                };
            };
        };
    };
    DocumentsController_cases: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            debtor: string;
                            identifier: string;
                            creditor: string;
                            reference: string;
                        }[];
                    };
                };
            };
        };
    };
    DocumentsController_attach: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DocumentsController_share: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DocumentsController_trashed: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            /** @enum {string} */
                            category: "REMINDER_LETTER" | "FORMAL_NOTICE" | "PAYMENT_PLAN" | "INVOICE" | "EVIDENCE" | "COURT" | "REMITTANCE" | "RECEIPT";
                            name: string;
                            title: string;
                            /** @enum {string} */
                            kind: "PDF" | "DOCX" | "PNG" | "JPEG";
                            size: string;
                            debtor: string;
                            creditor: string;
                            caseId: string | null;
                            /** Format: date */
                            trashedOn: string;
                            trashedBy: string;
                            /** Format: date */
                            erasedOn: string;
                        }[];
                    };
                };
            };
        };
    };
    DocumentsController_trash: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DocumentsController_restore: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DocumentsController_send: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DocumentsController_history: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: date-time */
                            at: string;
                            title: string;
                            who: string | null;
                            /** @enum {string} */
                            tone: "info" | "success" | "warning" | "danger" | "neutral";
                            detail?: string;
                        }[];
                    };
                };
            };
        };
    };
    DocumentsController_file: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Le fichier, sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DocumentsController_proof: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La preuve d’envoi, sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DocumentsController_original: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description L’original envoyé, avec le code d’accès, sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TemplatesController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            name: string;
                            channel: string;
                            /** @enum {string} */
                            category: "COLLECTION" | "BILLING";
                            date: string;
                            uses: number;
                            custom: boolean;
                            hidden: boolean;
                            whileHidden: string | null;
                            /** @enum {string|null} */
                            billing: "INVOICE" | "QUOTE" | "CONTRACT" | "CREDIT_NOTE" | null;
                            ready: boolean;
                        }[];
                    };
                };
            };
        };
    };
    TemplatesController_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    TemplatesController_previewFile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description L’aperçu en PDF, sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TemplatesController_render: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        subject: string;
                        html: string;
                        segments: {
                            text: string;
                            field: string | null;
                        }[];
                        incomplete: boolean;
                    };
                };
            };
        };
    };
    TemplatesController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        name: string;
                        channel: string;
                        /** @enum {string} */
                        category: "COLLECTION" | "BILLING";
                        date: string;
                        uses: number;
                        custom: boolean;
                        hidden: boolean;
                        whileHidden: string | null;
                        /** @enum {string|null} */
                        billing: "INVOICE" | "QUOTE" | "CONTRACT" | "CREDIT_NOTE" | null;
                        ready: boolean;
                        /** @enum {string} */
                        kind: "LETTER" | "EMAIL" | "SMS" | "INVOICE" | "CONTRACT";
                        registered: boolean;
                        quote: boolean;
                        credit: boolean;
                        version: number;
                        author: string;
                        usedBy: string;
                        subject: string | null;
                        body: string;
                        fileName: string;
                        fileSize: string;
                        source: string;
                        zones: {
                            name: string;
                            label: string;
                            max: number;
                            singleLine: boolean;
                            text: string;
                        }[];
                        fields: string[];
                        /** @enum {string} */
                        status: "PUBLISHED" | "IMPORTED" | "RESTORED" | "WAITING";
                        canImport: boolean;
                        canValidate: boolean;
                        validator: string;
                        pending: {
                            fileName: string;
                            accepted: boolean;
                            checks: {
                                /** @enum {string} */
                                level: "OK" | "WARNING" | "ERROR";
                                label: string;
                                detail: string;
                            }[];
                            zones: {
                                [key: string]: string;
                            };
                        } | null;
                        versions: {
                            number: number;
                            what: string;
                            who: string;
                            /** @enum {string} */
                            state: "PUBLISHED" | "ARCHIVED";
                        }[];
                        samples: {
                            id: string;
                            label: string;
                            values: {
                                [key: string]: string;
                            };
                        }[];
                    };
                };
            };
        };
    };
    TemplatesController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TemplatesController_hide: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TemplatesController_show: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TemplatesController_import: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TemplatesController_cancel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TemplatesController_undo: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TemplatesController_restore: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TemplatesController_submit: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TemplatesController_draft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        accepted: boolean;
                        checks: {
                            /** @enum {string} */
                            level: "OK" | "WARNING" | "ERROR";
                            label: string;
                            detail: string;
                        }[];
                        render: {
                            subject: string;
                            html: string;
                            segments: {
                                text: string;
                                field: string | null;
                            }[];
                            incomplete: boolean;
                        } | null;
                    };
                };
            };
        };
    };
    TemplatesController_preview: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    TemplatesController_test: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TemplatesController_review: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TransactionalEmailsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** @enum {string} */
                            id: "installment-reminder" | "installment-missed" | "debtor-new-message" | "case-closed" | "plan-signature-code" | "plan-signed" | "reminder-0" | "receipt" | "cheque-bounced" | "payment-plan-decision" | "debtor-request-received" | "creditor-invitation" | "creditor-password-reset" | "creditor-request" | "creditor-request-contact" | "creditor-report-available" | "remittance-invoice" | "creditor-new-activity" | "import-report" | "payment-plan-approval-request" | "staff-invitation" | "staff-password-reset" | "staff-new-device" | "staff-2fa-enabled" | "delegation-changed" | "scheduled-report" | "contact-message" | "ops-alert" | "staff-message" | "notifications-digest" | "email-verification";
                            name: string;
                            /** @enum {string} */
                            group: "DEBTOR" | "CREDITOR" | "STAFF" | "SEVERAL";
                            to: string;
                            trigger: string;
                            sent: boolean;
                            from: string;
                            replies: string;
                            attachment: string | null;
                            subject: string;
                            editable: boolean;
                            version: number;
                            /** @enum {string} */
                            status: "PUBLISHED" | "IMPORTED" | "RESTORED" | "WAITING";
                        }[];
                    };
                };
            };
        };
    };
    TransactionalEmailsController_preview: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        subject: string;
                        html: string;
                    };
                };
            };
        };
    };
    TransactionalEmailsController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        id: "installment-reminder" | "installment-missed" | "debtor-new-message" | "case-closed" | "plan-signature-code" | "plan-signed" | "reminder-0" | "receipt" | "cheque-bounced" | "payment-plan-decision" | "debtor-request-received" | "creditor-invitation" | "creditor-password-reset" | "creditor-request" | "creditor-request-contact" | "creditor-report-available" | "remittance-invoice" | "creditor-new-activity" | "import-report" | "payment-plan-approval-request" | "staff-invitation" | "staff-password-reset" | "staff-new-device" | "staff-2fa-enabled" | "delegation-changed" | "scheduled-report" | "contact-message" | "ops-alert" | "staff-message" | "notifications-digest" | "email-verification";
                        name: string;
                        /** @enum {string} */
                        group: "DEBTOR" | "CREDITOR" | "STAFF" | "SEVERAL";
                        to: string;
                        trigger: string;
                        sent: boolean;
                        from: string;
                        replies: string;
                        attachment: string | null;
                        subject: string;
                        editable: boolean;
                        version: number;
                        /** @enum {string} */
                        status: "PUBLISHED" | "IMPORTED" | "RESTORED" | "WAITING";
                        date: string;
                        author: string;
                        fileName: string;
                        fileSize: string;
                        source: string;
                        fields: string[];
                        pending: {
                            fileName: string;
                            accepted: boolean;
                            checks: {
                                /** @enum {string} */
                                level: "OK" | "WARNING" | "ERROR";
                                label: string;
                                detail: string;
                            }[];
                            source: string;
                        } | null;
                        canImport: boolean;
                        canValidate: boolean;
                        validator: string;
                        versions: {
                            number: number;
                            what: string;
                            who: string;
                            /** @enum {string} */
                            state: "PUBLISHED" | "ARCHIVED";
                        }[];
                    };
                };
            };
        };
    };
    TransactionalEmailsController_draft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        accepted: boolean;
                        checks: {
                            /** @enum {string} */
                            level: "OK" | "WARNING" | "ERROR";
                            label: string;
                            detail: string;
                        }[];
                        preview: {
                            subject: string;
                            html: string;
                        } | null;
                    };
                };
            };
        };
    };
    TransactionalEmailsController_import: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TransactionalEmailsController_cancel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TransactionalEmailsController_undo: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TransactionalEmailsController_restore: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TransactionalEmailsController_submit: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    TransactionalEmailsController_review: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DebtorController_session: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        greeting: string;
                        debtor: string;
                        cases: {
                            id: string;
                            reference: string;
                            creditor: string;
                            balance: number;
                            statusLabel: string;
                            /** @enum {string} */
                            statusTone: "neutral" | "info" | "success" | "warning" | "danger" | "violet";
                        }[];
                    };
                };
            };
        };
    };
    DebtorController_access: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        greeting: string;
                        debtor: string;
                        cases: {
                            id: string;
                            reference: string;
                            creditor: string;
                            balance: number;
                            statusLabel: string;
                            /** @enum {string} */
                            statusTone: "neutral" | "info" | "success" | "warning" | "danger" | "violet";
                        }[];
                    };
                };
            };
        };
    };
    DebtorController_logout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DebtorController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        reference: string;
                        creditor: string;
                        balance: number;
                        statusLabel: string;
                        /** @enum {string} */
                        statusTone: "neutral" | "info" | "success" | "warning" | "danger" | "violet";
                        debtor: string;
                        officer: string;
                        isIndividual: boolean;
                        principal: number;
                        interest: number;
                        indemnity: number;
                        paid: number;
                        invoices: {
                            id: string;
                            number: string;
                            reference: string;
                            dueOn: string;
                            amount: number;
                        }[];
                        payments: {
                            id: string;
                            amount: number;
                            date: string;
                            /** @enum {string} */
                            method: "CHEQUE" | "TRANSFER" | "CARD" | "DIRECT_DEBIT" | "CASH" | "UNSPECIFIED";
                            receiptId: string | null;
                            receiptFile: boolean;
                        }[];
                        next: {
                            date: string;
                            amount: number;
                        } | null;
                        lastMessage: {
                            who: string;
                            when: string;
                            text: string;
                        } | null;
                        unread: number;
                        plan: {
                            acceptedOn: string | null;
                            total: number;
                            /** @enum {string} */
                            method: "TRANSFER" | "CHEQUE";
                            fingerprint: string | null;
                            signedAt: string | null;
                            signer: string | null;
                            signedFile: boolean;
                            destinations: {
                                /** @enum {string} */
                                channel: "SMS" | "EMAIL";
                                destination: string;
                            }[];
                            installments: {
                                number: number;
                                dueOn: string;
                                amount: number;
                                /** @enum {string} */
                                status: "PAID" | "DUE" | "UPCOMING" | "LATE";
                            }[];
                        } | null;
                        payment: {
                            beneficiary: string;
                            iban: string;
                            bic: string;
                            reference: string | null;
                            chequeOrder: string;
                            chequeAddress: string;
                        };
                        contact: {
                            phone: string;
                            hours: string;
                        };
                    };
                };
            };
        };
    };
    DebtorController_link: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        identifier: {
                            /** @enum {string} */
                            kind: "SIREN" | "REFERENCE";
                            value: string;
                        };
                    };
                };
            };
        };
    };
    DebtorController_codeBySms: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        requested: true;
                    };
                };
            };
        };
    };
    DebtorController_limitedPayment: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        beneficiary: string;
                        iban: string;
                        bic: string;
                        reference: string | null;
                        chequeOrder: string;
                        chequeAddress: string;
                    };
                };
            };
        };
    };
    DebtorController_limitedRib: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Le RIB du compte dédié du cabinet, en PDF. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DebtorController_limitedMessage: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DebtorController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            mine: boolean;
                            who: string;
                            when: string;
                            text: string;
                            attachments: {
                                id: string;
                                name: string;
                            }[];
                            receipt: string | null;
                        }[];
                    };
                };
            };
        };
    };
    DebtorController_write: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DebtorController_read: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DebtorController_request: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DebtorController_accept: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Remplacé par « Signer l’échéancier » (`POST …/plan/signature`). */
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DebtorController_askCode: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        destination: string;
                        minutes: number;
                    };
                };
            };
        };
    };
    DebtorController_sign: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DebtorController_signedFile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Le PDF de l’échéancier signé et de son certificat, sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DebtorController_planFile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Le PDF de l’échéancier, sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DebtorController_receiptFile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Le PDF de la quittance, sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DebtorController_invoiceFile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La copie de la facture, sous un nom neutre : son numéro seul (question 271). */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    DebtorController_attach: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    StaffPortalController_answer: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PortalController_dashboard: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        kpis: {
                            label: string;
                            value: string;
                            hint: string;
                            percent?: number;
                        }[];
                        statuses: {
                            /** @enum {string} */
                            status: "NEW" | "REMINDING" | "PLAN" | "ON_HOLD" | "LITIGATION" | "SETTLED" | "LOST";
                            count: number;
                        }[];
                        months: {
                            label: string;
                            amount: number;
                        }[];
                        activity: {
                            id: string;
                            who: string;
                            what: string;
                            when: string;
                            /** @enum {string} */
                            tone: "success" | "warning" | "danger" | "info";
                        }[];
                        approvals: {
                            id: string;
                            caseId: string;
                            debtor: string;
                            reference: string;
                            months: number;
                            installment: number;
                            total: number;
                            firstOn: string;
                            reason: string;
                            /** @enum {string} */
                            status: "PENDING" | "ACCEPTED" | "REFUSED";
                        }[];
                    };
                };
            };
        };
    };
    PortalController_payouts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        rateLabel: string;
                        rate: number | null;
                        next: {
                            date: string;
                            net: number;
                            collected: number;
                            fee: number;
                        };
                        year: {
                            paid: number;
                            recovered: number;
                            fees: number;
                        };
                        items: {
                            id: string;
                            date: string;
                            /** Format: date */
                            on: string;
                            count: number;
                            collected: number;
                            fee: number;
                            net: number;
                        }[];
                    };
                };
            };
        };
    };
    PortalController_documents: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            name: string;
                            meta: string;
                            extension: string;
                            available: boolean;
                        }[];
                    };
                };
            };
        };
    };
    PortalController_reports: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        day: number | null;
                        items: {
                            month: string;
                            name: string;
                            /** Format: date */
                            from: string;
                            /** Format: date */
                            to: string;
                            /** Format: date */
                            availableOn: string;
                            available: boolean;
                        }[];
                    };
                };
            };
        };
    };
    PortalController_agreement: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        agreement: {
                            /** Format: date */
                            on: string;
                            size: string;
                        } | null;
                    };
                };
            };
        };
    };
    PortalController_agreementFile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La convention signée, sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PortalController_file: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Le fichier, sous un nom neutre. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PortalController_statement: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Le relevé de la période, en CSV. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PortalController_askStatementPdf: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    PortalController_statementPdf: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Le relevé de la période, en PDF. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PortalController_billing: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            /** @enum {string} */
                            kind: "INVOICE" | "CREDIT_NOTE";
                            number: string;
                            /** Format: date */
                            issuedOn: string;
                            net: number;
                            vat: number;
                            gross: number;
                            corrects: string | null;
                        }[];
                    };
                };
            };
        };
    };
    PortalController_askBillingPdf: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    PortalController_billingPdf: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La facture ou l’avoir en PDF. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PortalController_cases: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            /** @enum {string} */
                            status: "NEW" | "REMINDING" | "PLAN" | "ON_HOLD" | "LITIGATION" | "SETTLED" | "LOST";
                            debtor: string;
                            externalReference: string;
                            reference: string;
                            invoices: string;
                            entrusted: number;
                            recovered: number;
                            last: string;
                            steps: {
                                title: string;
                                date: string;
                                note?: string;
                            }[];
                            insolvency: {
                                /** @enum {string} */
                                kind: "ANNOUNCEMENT" | "CORRECTION" | "CANCELLATION";
                                /** @enum {string} */
                                nature: "OPENING_SAFEGUARD" | "OPENING_RECOVERY" | "OPENING_LIQUIDATION" | "EXTENSION" | "CONVERSION_RECOVERY" | "CONVERSION_LIQUIDATION" | "RESOLUTION_RECOVERY" | "RESOLUTION_LIQUIDATION" | "PLAN_SAFEGUARD" | "PLAN_RECOVERY" | "PLAN_TRANSFER" | "PLAN_CHANGE" | "END_OF_PROCEDURE" | "CLOSURE_NO_ASSETS" | "CLOSURE_PAID" | "CLAIMS_FILED" | "DISTRIBUTION_FILED" | "PERSONAL_BANKRUPTCY" | "MANAGEMENT_BAN" | "APPEAL_REVERSAL" | "OTHER";
                                /** Format: date */
                                judgedOn: string | null;
                                /** Format: date */
                                publishedOn: string;
                                /** Format: date */
                                claimDeadline: string | null;
                            } | null;
                            signedPlan: {
                                /** Format: date-time */
                                signedAt: string;
                                signer: string;
                                document: string | null;
                            } | null;
                            plan: {
                                /** @enum {string} */
                                state: "WAITING_CREDITOR" | "WAITING_DEBTOR" | "ON_TRACK" | "DEFAULT" | "DONE";
                                total: number;
                                /** @enum {string} */
                                method: "CHEQUE" | "TRANSFER";
                                installments: {
                                    number: number;
                                    /** Format: date */
                                    date: string;
                                    amount: number;
                                    /** @enum {string} */
                                    state: "PAID" | "MISSED" | "UPCOMING";
                                }[];
                            } | null;
                        }[];
                        counts: {
                            [key: string]: number;
                        };
                    };
                };
            };
        };
    };
    PortalController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        /** @enum {string} */
                        status: "NEW" | "REMINDING" | "PLAN" | "ON_HOLD" | "LITIGATION" | "SETTLED" | "LOST";
                        debtor: string;
                        externalReference: string;
                        reference: string;
                        invoices: string;
                        entrusted: number;
                        recovered: number;
                        last: string;
                        steps: {
                            title: string;
                            date: string;
                            note?: string;
                        }[];
                        insolvency: {
                            /** @enum {string} */
                            kind: "ANNOUNCEMENT" | "CORRECTION" | "CANCELLATION";
                            /** @enum {string} */
                            nature: "OPENING_SAFEGUARD" | "OPENING_RECOVERY" | "OPENING_LIQUIDATION" | "EXTENSION" | "CONVERSION_RECOVERY" | "CONVERSION_LIQUIDATION" | "RESOLUTION_RECOVERY" | "RESOLUTION_LIQUIDATION" | "PLAN_SAFEGUARD" | "PLAN_RECOVERY" | "PLAN_TRANSFER" | "PLAN_CHANGE" | "END_OF_PROCEDURE" | "CLOSURE_NO_ASSETS" | "CLOSURE_PAID" | "CLAIMS_FILED" | "DISTRIBUTION_FILED" | "PERSONAL_BANKRUPTCY" | "MANAGEMENT_BAN" | "APPEAL_REVERSAL" | "OTHER";
                            /** Format: date */
                            judgedOn: string | null;
                            /** Format: date */
                            publishedOn: string;
                            /** Format: date */
                            claimDeadline: string | null;
                        } | null;
                        signedPlan: {
                            /** Format: date-time */
                            signedAt: string;
                            signer: string;
                            document: string | null;
                        } | null;
                        plan: {
                            /** @enum {string} */
                            state: "WAITING_CREDITOR" | "WAITING_DEBTOR" | "ON_TRACK" | "DEFAULT" | "DONE";
                            total: number;
                            /** @enum {string} */
                            method: "CHEQUE" | "TRANSFER";
                            installments: {
                                number: number;
                                /** Format: date */
                                date: string;
                                amount: number;
                                /** @enum {string} */
                                state: "PAID" | "MISSED" | "UPCOMING";
                            }[];
                        } | null;
                    };
                };
            };
        };
    };
    PortalController_decide: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PortalController_deposit: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    PortalController_attach: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                    };
                };
            };
        };
    };
    PortalController_readImport: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        lines: number;
                        valid: number;
                        total: number;
                        /** @default 0 */
                        contacts: number;
                        errors: {
                            line: number;
                            message: string;
                        }[];
                        headers?: string[];
                        missing?: ("debiteur" | "siret" | "email" | "telephone" | "adresse" | "code_postal" | "ville" | "numero_facture" | "date_emission" | "date_echeance" | "montant_ttc")[];
                        aiColumns?: boolean;
                    };
                };
            };
        };
    };
    PortalController_confirm: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        created: number;
                        pending: number;
                    };
                };
            };
        };
    };
    PortalRequestsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            reference: string;
                            debtor: string;
                            /** @enum {string} */
                            topic: "MISSING_ATTACHMENT" | "PLAN_AGREEMENT" | "OTHER" | "ADDRESS_CHECK";
                            text: string;
                            /** Format: date */
                            askedOn: string;
                            /** @enum {string} */
                            state: "OPEN" | "ANSWERED";
                            closed: boolean;
                            answer: {
                                text: string;
                                /** Format: date */
                                on: string;
                                files: number;
                            } | null;
                        }[];
                    };
                };
            };
        };
    };
    PortalRequestsController_answer: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    ShellController_shell: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        creditors: {
                            id: string;
                            name: string;
                            initials: string;
                            siren?: string;
                            count: number;
                        }[];
                        counts: {
                            teamOnline: number;
                            remindersToday: number;
                            litigationUrgent: number;
                            callQueue: number;
                            unreadEmails: number;
                            unreadSms: number;
                        };
                        notifications: {
                            id: string;
                            /** @enum {string} */
                            kind: "PAYMENT" | "MESSAGE" | "DEADLINE" | "CREDITOR" | "SYSTEM";
                            text: string;
                            meta: string;
                            href: string;
                            unread: boolean;
                        }[];
                        recentCases: {
                            id: string;
                            /** @enum {string} */
                            kind: "DEBTOR" | "CREDITOR" | "INVOICE";
                            title: string;
                            sub: string;
                            href: string;
                            initials: string;
                        }[];
                    };
                };
            };
        };
    };
    ShellController_search: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        id: string;
                        /** @enum {string} */
                        kind: "DEBTOR" | "CREDITOR" | "INVOICE";
                        title: string;
                        sub: string;
                        href: string;
                        initials: string;
                    }[];
                };
            };
        };
    };
    EnrichmentController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        connected: boolean;
                        jobs: {
                            /** Format: uuid */
                            id: string;
                            /** @enum {string} */
                            status: "RUNNING" | "FINISHED";
                            total: number;
                            done: number;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            finishedAt: string | null;
                            /** Format: date-time */
                            expiresAt: string;
                        }[];
                    };
                };
            };
        };
    };
    EnrichmentController_send: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** @enum {string} */
                        status: "RUNNING" | "FINISHED";
                        total: number;
                        done: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        finishedAt: string | null;
                        /** Format: date-time */
                        expiresAt: string;
                        columns: {
                            [key: string]: string;
                        };
                    };
                };
            };
            /** @description ENRICHMENT_OFF (409); CSV_UNREADABLE, CSV_COLUMNS, CSV_TOO_LONG (422); ENRICHMENT_UNAVAILABLE (503) */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    EnrichmentController_file: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    EnrichmentController_remove: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    EmailCheckController_staff: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        verdict: "DELIVERABLE" | "DOMAIN_OK" | "NO_MAIL" | "REFUSED" | "DISPOSABLE" | "UNKNOWN";
                        suggestion: string | null;
                    };
                };
            };
        };
    };
    EmailCheckController_partner: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        verdict: "DELIVERABLE" | "DOMAIN_OK" | "NO_MAIL" | "REFUSED" | "DISPOSABLE" | "UNKNOWN";
                        suggestion: string | null;
                    };
                };
            };
        };
    };
    EmailCheckController_debtor: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        verdict: "DELIVERABLE" | "DOMAIN_OK" | "NO_MAIL" | "REFUSED" | "DISPOSABLE" | "UNKNOWN";
                        suggestion: string | null;
                    };
                };
            };
        };
    };
}
