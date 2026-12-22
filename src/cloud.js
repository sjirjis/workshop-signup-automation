// Entry point on Cloudflare. Each visitor gets their own Durable Object holding their demo data,
// so requests from one visitor run one at a time and nobody shares data. It erases itself after a day.
import { tourVideo } from './tour-video.js';
import { DurableObject } from 'cloudflare:workers';
import worker, { cookieSid, handle, isDynamic } from './worker.js';

const DAY = 86_400_000;

export class VisitorBox extends DurableObject {
  queue = Promise.resolve();

  fetch(request) {
    const run = this.queue.then(() => this.answer(request));
    this.queue = run.catch(() => {});
    return run;
  }

  async answer(request) {
    const { storage } = this.ctx;
    const store = {
      load: async () => (await storage.get('box')) || null,
      save: async (id, box) => {
        if ((await storage.getAlarm()) === null) await storage.setAlarm(Date.now() + DAY);
        await storage.put('box', box);
      },
    };
    return handle(request, this.env, store, request.headers.get('X-New-Visitor'));
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === '/tour.mp4') return tourVideo(request, env.ASSETS);
    if (!isDynamic(request)) return worker.fetch(request, env);
    let body;
    if (!['GET', 'HEAD'].includes(request.method)) {
      if (Number(request.headers.get('Content-Length')) > 10_000) return new Response(null, { status: 413 });
      body = await request.arrayBuffer();
      if (body.byteLength > 10_000) return new Response(null, { status: 413 });
    }
    // The visitor may arrive with no cookie, or with one whose data has already been erased.
    const sid = cookieSid(request) || crypto.randomUUID();
    const headers = new Headers(request.headers);
    headers.set('X-New-Visitor', sid);
    try {
      const box = env.VISITORS.get(env.VISITORS.idFromName(sid));
      return await box.fetch(new Request(request.url, { method: request.method, headers, body }));
    } catch (err) {
      console.error(err);
      return Response.json({ error: 'Something went wrong in the demo. Try again.' }, { status: 500 });
    }
  },
};
