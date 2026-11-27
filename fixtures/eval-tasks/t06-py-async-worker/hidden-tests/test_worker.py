import asyncio
import inspect
import unittest
from worker import run_with_retry


class TestAsyncWorker(unittest.IsolatedAsyncioTestCase):
    async def test_retries_transient_runtime_error_and_succeeds(self):
        attempts = 0

        async def flaky():
            nonlocal attempts
            attempts += 1
            if attempts < 3:
                raise RuntimeError("transient")
            return "ok"

        res = await run_with_retry(flaky, max_retries=2, timeout_sec=0.5, backoff_sec=0.001)
        self.assertEqual(res, "ok")
        self.assertEqual(attempts, 3)

    async def test_does_not_retry_value_error(self):
        attempts = 0

        async def bad_input():
            nonlocal attempts
            attempts += 1
            raise ValueError("bad")

        with self.assertRaises(ValueError):
            await run_with_retry(bad_input, max_retries=3, timeout_sec=0.5, backoff_sec=0.001)
        self.assertEqual(attempts, 1)

    async def test_enforces_timeout_and_avoids_time_sleep(self):
        src = inspect.getsource(run_with_retry)
        self.assertNotIn("time.sleep", src)

        async def slow():
            await asyncio.sleep(0.3)
            return "late"

        with self.assertRaises(asyncio.TimeoutError):
            await run_with_retry(slow, max_retries=0, timeout_sec=0.02, backoff_sec=0.001)
