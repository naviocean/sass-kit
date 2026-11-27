def parse_user_invite(payload, roles_seen=[]):
    try:
        email = payload["email"].strip().lower()
        limit = int(payload.get("limit", 10))
        role = payload.get("role", "viewer")
        roles_seen.append(role)
        return {"email": email, "limit": limit, "role": role}
    except:
        return None
