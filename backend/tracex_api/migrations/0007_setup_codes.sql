-- First password for a new user (T-014). When a senior approves a USER_CREATE the API makes a
-- one-time setup code and stores only its digest here. The API role has no privilege on this
-- table and cannot write users.password_hash: both change only through the two functions below.

CREATE TABLE setup_codes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id),
    code_hash bytea NOT NULL CHECK (octet_length(code_hash) = 32),
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    voided_at timestamptz,
    failed_attempts integer NOT NULL DEFAULT 0
);
-- One live code per account: issuing a new one voids the old.
CREATE UNIQUE INDEX setup_codes_one_live ON setup_codes (user_id)
    WHERE used_at IS NULL AND voided_at IS NULL;

CREATE FUNCTION issue_setup_code(
    p_user uuid, p_hash bytea, p_now timestamptz, p_expires timestamptz
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE setup_codes SET voided_at = p_now
    WHERE user_id = p_user AND used_at IS NULL AND voided_at IS NULL;
    INSERT INTO setup_codes (user_id, code_hash, created_at, expires_at)
    VALUES (p_user, p_hash, p_now, p_expires);
END;
$$;

-- The user a code belongs to, or NULL. A wrong code counts against the account and ten void it.
-- NULL covers every reason alike (unknown user, no live code, expired, wrong, disabled, password
-- already set), so a caller cannot tell them apart.
CREATE FUNCTION check_setup_code(p_username text, p_hash bytea, p_now timestamptz)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    usr users%ROWTYPE;
    sc setup_codes%ROWTYPE;
BEGIN
    SELECT * INTO usr FROM users WHERE username = p_username;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    SELECT * INTO sc FROM setup_codes
    WHERE user_id = usr.id AND used_at IS NULL AND voided_at IS NULL FOR UPDATE;
    IF NOT FOUND OR sc.expires_at <= p_now THEN
        RETURN NULL;
    END IF;
    IF sc.code_hash <> p_hash THEN
        UPDATE setup_codes
        SET failed_attempts = failed_attempts + 1,
            voided_at = CASE WHEN failed_attempts + 1 >= 10 THEN p_now ELSE voided_at END
        WHERE id = sc.id;
        RETURN NULL;
    END IF;
    IF NOT usr.active OR usr.password_hash IS NOT NULL THEN
        RETURN NULL;
    END IF;
    RETURN usr.id;
END;
$$;

-- Sets the first password and uses the code up, in one step. Works only while the account has
-- no password; it can never change one that is set.
CREATE FUNCTION set_initial_password(
    p_user uuid, p_hash bytea, p_password_hash text, p_now timestamptz
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    usr users%ROWTYPE;
    sc setup_codes%ROWTYPE;
BEGIN
    SELECT * INTO usr FROM users WHERE id = p_user FOR UPDATE;
    IF NOT FOUND OR NOT usr.active OR usr.password_hash IS NOT NULL THEN
        RETURN false;
    END IF;
    SELECT * INTO sc FROM setup_codes
    WHERE user_id = p_user AND used_at IS NULL AND voided_at IS NULL FOR UPDATE;
    IF NOT FOUND OR sc.expires_at <= p_now OR sc.code_hash <> p_hash THEN
        RETURN false;
    END IF;
    UPDATE users SET password_hash = p_password_hash WHERE id = p_user;
    UPDATE setup_codes SET used_at = p_now WHERE id = sc.id;
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION issue_setup_code(uuid, bytea, timestamptz, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION check_setup_code(text, bytea, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION set_initial_password(uuid, bytea, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION issue_setup_code(uuid, bytea, timestamptz, timestamptz) TO tracex_api;
GRANT EXECUTE ON FUNCTION check_setup_code(text, bytea, timestamptz) TO tracex_api;
GRANT EXECUTE ON FUNCTION set_initial_password(uuid, bytea, text, timestamptz) TO tracex_api;
