import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))


def test_stream_switches_to_new_frames(monkeypatch):
	import asyncio

	import src.server as server
	from sc.game.telemetry.v1 import api_pb2, types_pb2

	def frames(start):
		for sequence in range(start, start + 1000):
			yield api_pb2.TelemetryStreamResponse(header=types_pb2.FrameHeader(sequence=sequence))

	async def no_broadcast(payload):
		await asyncio.sleep(0.001)

	monkeypatch.setattr(server, "broadcast", no_broadcast)

	async def run():
		server.set_frames(frames(5000))
		task = asyncio.create_task(server.stream_frames())
		await asyncio.sleep(0.2)
		assert server.latest["sequence"] >= 5000
		server.set_frames(frames(1))
		await asyncio.sleep(0.2)
		task.cancel()
		await asyncio.gather(task, return_exceptions=True)
		assert server.latest["sequence"] < 5000 and server.latest["frozen"] is False

	asyncio.run(run())
