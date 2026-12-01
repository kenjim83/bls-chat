import { expect, test } from "@playwright/test";

const MODEL = "z-ai/glm-5.3-flash";

async function seedConversation(request: import("@playwright/test").APIRequestContext, title: string) {
  const res = await request.post("/api/v1/conversations", { data: { model: MODEL, title } });
  expect(res.status()).toBe(201);
  return (await res.json()).conversation.id as string;
}

test("rename, search and delete a conversation", async ({ page, request }) => {
  const title = `E2E ${Date.now()}`;
  const id = await seedConversation(request, title);

  await page.goto(`/c/${id}`);
  const sidebar = page.getByRole("navigation", { name: "Conversations" });
  await expect(sidebar.getByRole("link", { name: title })).toHaveAttribute("aria-current", "page");

  // Rename via the item menu.
  await sidebar.getByRole("button", { name: `Actions for ${title}` }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const input = page.getByRole("textbox", { name: "Conversation title" });
  await expect(input).toBeFocused();
  await input.fill(`${title} renamed`);
  await input.press("Enter");
  await expect(sidebar.getByRole("link", { name: `${title} renamed` })).toBeVisible();

  // Search by title.
  await page.getByRole("textbox", { name: "Search conversations" }).fill("renamed");
  await expect(page.getByRole("list", { name: "Search results" })).toContainText(`${title} renamed`);
  await page.getByRole("button", { name: "Clear search" }).click();

  // Delete the open conversation: returns to a new chat.
  await sidebar.getByRole("button", { name: `Actions for ${title} renamed` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL("/");
  await expect(sidebar.getByRole("link", { name: `${title} renamed` })).toHaveCount(0);
  expect((await request.get(`/api/v1/conversations/${id}`)).status()).toBe(404);
});

test("API validates input", async ({ request }) => {
  expect((await request.patch("/api/v1/conversations/x", { data: { title: "" } })).status()).toBe(400);
  expect((await request.post("/api/v1/conversations", { data: { model: "not-a-model" } })).status()).toBe(400);
  expect((await request.get("/api/v1/conversations/bad id!")).status()).toBe(400);
});

// Real model call: costs a few cents of OpenRouter credit. Run with E2E_LLM=1.
test("new chat streams an answer and gets a title", async ({ page }) => {
  test.skip(!process.env.E2E_LLM, "set E2E_LLM=1 to run the live model test");
  test.setTimeout(120_000);
  await page.goto("/");
  await page.getByRole("textbox", { name: "Ask about U.S. labor data" }).fill(
    "What was the unemployment rate in April 2020?",
  );
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/c\//);
  await expect(page.getByText("LNS14000000").first()).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText("14.8%").first()).toBeVisible();
});
