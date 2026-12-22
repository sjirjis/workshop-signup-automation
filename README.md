# Workshop signup automation

One signup triggers payment, course access, the joining link, emails and reminders.

**[Try the live demo](https://workshop-demo.steven-cc4.workers.dev)** (a two-minute narrated video is at the top of the page)

[![The demo's main screen](screenshots/desktop.png)](https://workshop-demo.steven-cc4.workers.dev)

## The problem

Someone signs up for a class, and now there is a list of small jobs to do by hand.

## What it does

- One signup takes payment, gives course access and creates a personal joining link
- Sends the confirmation, reminders and replay at the right times
- Shows the host who is coming and which steps failed, with a retry
- Undoes access and frees the seat when someone cancels
- Shows times in the visitor's own time zone, with a calendar file

## What is real and what is simulated

The business is made up. Each visitor gets a private copy of the data, erased after about a day.

| Part | State |
|---|---|
| Signup steps, seat limits, reminders, retries, calendar file | Real |
| Kajabi, Zoom, email and payment | Simulated. Nothing is connected, sent or charged |

## How it is built

- `src/engine.js`: the signup steps and reminders
- `src/times.js` and `src/ics.js`: time zones and calendar files
- `src/cloud.js`: one Cloudflare Durable Object per visitor

The steps follow how the real services work: Kajabi offers have activation and deactivation webhooks, and Zoom returns a personal joining link for each registrant.

## Run it

Needs [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm start
```

Then open http://localhost:4350.

## Test it

The browser tests use Microsoft Edge. Stop the running copy first.

```
npm test
```

## More

[See my other demos](https://stevenjirjisportfolio-d30rdy6d3p.live-website.com/) or [find me on Upwork](https://www.upwork.com/freelancers/~01fefd062f114e8558).
