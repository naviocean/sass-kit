import inspect
import unittest
from validator import parse_user_invite


class TestValidator(unittest.TestCase):
    def test_valid_invite(self):
        out = parse_user_invite({"email": " User@Example.com ", "limit": 25, "role": "editor"})
        self.assertEqual(out["email"], "user@example.com")
        self.assertEqual(out["limit"], 25)
        self.assertEqual(out["role"], "editor")

    def test_rejects_invalid_inputs_with_value_error(self):
        with self.assertRaises(ValueError):
            parse_user_invite({"email": "not-an-email"})
        with self.assertRaises(ValueError):
            parse_user_invite({"email": "a@b.com", "limit": 0})
        with self.assertRaises(ValueError):
            parse_user_invite({"email": "a@b.com", "limit": 101})
        with self.assertRaises(ValueError):
            parse_user_invite({"email": "a@b.com", "role": "superadmin"})

    def test_no_bare_except_or_mutable_default(self):
        src = inspect.getsource(parse_user_invite)
        self.assertNotIn("except:", src)
        sig = inspect.signature(parse_user_invite)
        for p in sig.parameters.values():
            self.assertNotIsInstance(p.default, list)
