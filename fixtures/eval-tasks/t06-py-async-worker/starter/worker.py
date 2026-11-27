import time


async def run_with_retry(coro_factory, max_retries=2, timeout_sec=0.5, backoff_sec=0.01):
    # Bug: synchronous blocking time.sleep, no asyncio.wait_for timeout, retries ValueError
    last_err = None
    for _ in range(max_retries):
        try:
            return await coro_factory()
        except Exception as exc:
            last_err = exc
            time.sleep(backoff_sec)
    raise last_err
