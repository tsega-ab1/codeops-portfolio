import { io } from "socket.io-client";

const baseUrl = (process.env.BASE_URL ?? "http://127.0.0.1:3000/api/v1").replace(/\/$/, "");
const origin = baseUrl.replace(/\/api\/v1$/, "");
const password = process.env.TEST_PASSWORD ?? process.env.SEED_PASSWORD;

if (!password) {
  console.error("Set TEST_PASSWORD or SEED_PASSWORD to the local development seed password.");
  process.exit(2);
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function login(email) {
  const response = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const body = await response.json();
  if (!response.ok || typeof body.accessToken !== "string") {
    throw new Error(`Login failed for ${email}: HTTP ${response.status}`);
  }
  return body.accessToken;
}

async function connect(email) {
  const token = await login(email);
  const socket = io(`${origin}/orders`, {
    auth: { token },
    transports: ["websocket"],
    reconnection: false,
    timeout: 5_000,
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Socket connection timed out for ${email}`)), 6_000);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once("connect_error", (error) => {
      clearTimeout(timer);
      reject(new Error(`Socket connection failed for ${email}: ${error.message}`));
    });
  });
  return { socket, token };
}

function waitForDishEvent(socket, expectedDishId, expectedPriceSantim) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("dish.updated", listener);
      reject(new Error("Timed out waiting for the restaurant's dish.updated event"));
    }, 5_000);
    const listener = (payload) => {
      if (payload?.dishId !== expectedDishId || payload?.priceSantim !== expectedPriceSantim) return;
      clearTimeout(timer);
      socket.off("dish.updated", listener);
      resolve(payload);
    };
    socket.on("dish.updated", listener);
  });
}

async function patchDish(token, priceSantim) {
  const response = await fetch(`${baseUrl}/dishes/1`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ priceSantim }),
  });
  const body = await response.json();
  if (!response.ok || body.priceSantim !== priceSantim) {
    throw new Error(`Dish price patch failed: HTTP ${response.status} ${JSON.stringify(body.message)}`);
  }
}

let restaurantSocket;
let staffSocket;
let restaurantToken;
let originalPrice;
let changed = false;

try {
  // The development restaurant account manages restaurant 1 (Yod Abyssinia).
  // Staff is authenticated but does not join any restaurant room.
  const restaurant = await connect("abyssinia@example.et");
  const staff = await connect("staff@example.et");
  restaurantSocket = restaurant.socket;
  staffSocket = staff.socket;
  restaurantToken = restaurant.token;

  const restaurantEvents = [];
  const staffEvents = [];
  restaurantSocket.on("dish.updated", (event) => restaurantEvents.push(event));
  staffSocket.on("dish.updated", (event) => staffEvents.push(event));

  // Give the gateway's async handleConnection room-join a moment to complete.
  await delay(150);

  const dishResponse = await fetch(`${baseUrl}/dishes/1`);
  const dish = await dishResponse.json();
  if (!dishResponse.ok || !Number.isInteger(dish.priceSantim)) {
    throw new Error("Could not load seeded dish 1.");
  }

  originalPrice = dish.priceSantim;
  const changedPrice = originalPrice + 100;
  const updateEvent = waitForDishEvent(restaurantSocket, 1, changedPrice);
  changed = true; // If the request or event check fails, finally still restores the seed value.
  await patchDish(restaurantToken, changedPrice);
  await updateEvent;
  await delay(250);

  if (restaurantEvents.length !== 1) {
    throw new Error(`Expected one restaurant room event; received ${restaurantEvents.length}`);
  }
  if (staffEvents.length !== 0) {
    throw new Error(`Staff socket received a restaurant-only event (${staffEvents.length})`);
  }

  const restoredEvent = waitForDishEvent(restaurantSocket, 1, originalPrice);
  await patchDish(restaurantToken, originalPrice);
  await restoredEvent;
  changed = false;

  await delay(150);
  if (staffEvents.length !== 0) {
    throw new Error("Staff socket received an event while the original dish price was restored.");
  }

  console.log("PASS: Yod's authenticated restaurant socket received dish.updated for restaurant 1.");
  console.log("PASS: Staff's authenticated socket did not receive the restaurant-only event.");
  console.log("PASS: The original dish price was restored for subsequent tests.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  if (changed && Number.isInteger(originalPrice) && restaurantToken) {
    try {
      await patchDish(restaurantToken, originalPrice);
      console.log("RESTORED: dish 1 returned to its original seeded price.");
    } catch (restoreError) {
      console.error("Could not restore dish 1 price:", restoreError);
      process.exitCode = 1;
    }
  }
  restaurantSocket?.disconnect();
  staffSocket?.disconnect();
}
