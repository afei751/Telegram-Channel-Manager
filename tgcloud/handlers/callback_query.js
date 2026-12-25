import {run} from "../lib/main.js";
export default async function (payload) {
  await run(payload,"callback_query");
}

