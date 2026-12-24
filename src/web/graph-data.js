// The flight values of the last half hour, the same on every device: the server keeps them (src/history.py, Recent).
// A page asks for all of them once; every message then brings the newest one. The counts tell when one was missed.
// Pure but for `load`: Node tests import it.

const KEEP_S = 30 * 60, TAIL = 60, RETRY_MS = 3000;

export class GraphData {
	/** load() asks the server for everything. */
	constructor(load) {
		this.load = load;
		this.tail = [];  // the last messages, for what came while loading
		this.triedAt = -Infinity;
		this.adopt({ key: null, now: null, n: 0, events_n: 0, samples: [], events: [] });
	}

	adopt({ key, now, n, events_n, samples, events }) {
		Object.assign(this, { key, now, n, eventsN: events_n, samples, events, whole: key !== null });
	}

	/** A message's news: { key, now, n, events_n, sample, event }. */
	follow(news) {
		if (!news) return;
		if (news.key !== this.tail.at(-1)?.key) this.tail = [];
		this.tail.push(news);
		if (this.tail.length > TAIL) this.tail.shift();
		this.add(news);
	}

	add(news) {
		if (!this.whole) return;
		const samples = news.n - this.n, events = news.events_n - this.eventsN;
		if (news.key !== this.key || samples > 1 || events > 1) {
			this.whole = false;  // something is missing: asked for again when a graph is drawn
			return;
		}
		if (samples < 0 || events < 0) return;  // older than what was loaded
		if (samples) this.samples.push(news.sample);
		if (events && news.event) this.events.push(news.event);
		Object.assign(this, { n: news.n, eventsN: news.events_n, now: news.now });
		for (const kept of [this.samples, this.events]) {
			let old = 0;
			while (old < kept.length && kept[old][0] < this.now - KEEP_S) old++;
			if (old) kept.splice(0, old);
		}
	}

	/** Call when a graph is drawn: loads what is missing, one request at a time. */
	async want(at = Date.now()) {
		if (this.whole || this.loading || !this.tail.length || at - this.triedAt < RETRY_MS) return;
		this.loading = true;
		this.triedAt = at;
		try {
			this.adopt(await this.load());
			for (const news of this.tail) this.add(news);
		} catch { /* tried again */ } finally {
			this.loading = false;
		}
	}
}
