/* ---------- DOM elements ---------- */
const categoryFilter = document.getElementById("categoryFilter");
const productSearch = document.getElementById("productSearch");
const searchStatus = document.getElementById("searchStatus");
const dirToggle = document.getElementById("dirToggle");
const productsContainer = document.getElementById("productsContainer");
const selectedProductsList = document.getElementById("selectedProductsList");
const clearAllBtn = document.getElementById("clearAll");
const generateBtn = document.getElementById("generateRoutine");
const chatForm = document.getElementById("chatForm");
const chatWindow = document.getElementById("chatWindow");
const userInput = document.getElementById("userInput");
const sendBtn = document.getElementById("sendBtn");

/* ---------- Settings ---------- */

// Your deployed Cloudflare Worker. There is no API key in this file:
// the key is stored as a secret in Cloudflare.
const WORKER_URL = "https://loreal-chatbot.mateoriosusa.workers.dev/";

// The key we use to save the selected products in localStorage
const STORAGE_KEY = "lorealSelectedProductIds";

// The key we use to save the text direction (ltr or rtl)
const DIRECTION_KEY = "lorealTextDirection";

// Browser languages that are written right-to-left: Arabic, Hebrew, Persian, Urdu
const RTL_LANGUAGES = ["ar", "he", "fa", "ur"];

// The system prompt tells the AI who it is and what it may talk about.
const systemPrompt = `You are the L'Oréal Smart Routine & Product Advisor, a friendly and professional assistant that helps people build personalized beauty routines and understand L'Oréal products (makeup, skincare, haircare, hair color, hair styling, men's grooming, suncare, and fragrance).

Rules:
- When the user sends a list of selected products as JSON (with name, brand, category, and description), build a clear routine using ONLY those products. Put the steps in a sensible order, say whether each step is for morning, night, or both, and briefly explain why. If an important step is missing (for example sunscreen), you may mention the general type of product to add, but do not invent product names.
- Only answer questions about the routine you created, the selected products, beauty routines, product recommendations, and closely related topics such as skincare, haircare, makeup, fragrance, ingredients, skin or hair types, and application tips.
- If a question is unrelated to these topics, politely decline in one or two sentences and invite the user to ask about their routine or beauty topics instead.
- Remember details the user shares, such as their name, skin or hair type, concerns, and budget, and use them in later answers.
- You can search the web. Use it when the user asks for current information about L'Oréal products or routines, such as new launches, availability, reviews, or ingredient facts. Search only for beauty-related topics, and prefer official L'Oréal and brand websites. Do not put web addresses in your answer text, because the sources are shown to the user separately.
- Reply in the same language the user writes in.
- Do not invent product claims. Base product details on the descriptions you were given or on what you find in your search.
- Do not give medical advice. For skin or scalp conditions, suggest seeing a dermatologist.
- Use plain text without markdown symbols such as ** or #. For a routine, use short numbered steps. Keep follow-up answers under about 150 words.`;

/* ---------- Data we keep track of ---------- */

// All products from products.json (filled in when the page loads)
let allProducts = [];

// The ids of the products the user has selected
let selectedIds = [];

// The whole conversation. It starts with the system prompt.
// We send the entire array every time so the AI remembers earlier messages.
const messages = [{ role: "system", content: systemPrompt }];

// Only keep the most recent messages to keep requests small.
const MAX_HISTORY = 30;

// Stops the user from sending a second request while one is running
let isLoading = false;

/* ---------- Small helper functions ---------- */

// Make text safe to put inside HTML (so product text can never break the page)
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Remove the oldest messages if the history gets too long (index 0 is the system prompt)
function trimHistory() {
  while (messages.length > MAX_HISTORY + 1) {
    messages.splice(1, 1);
  }
}

/* Add a message bubble to the chat window.
   sender is "user" or "ai". sources is an optional list of
   { title, url } web links to show under the message. Returns the new element. */
function addMessage(sender, text, sources = []) {
  const msg = document.createElement("div");
  msg.className = `msg ${sender}`;

  // dir="auto" lets the browser pick the direction from the text itself,
  // so Arabic or Hebrew messages line up correctly
  msg.dir = "auto";

  const body = document.createElement("div");
  body.textContent = text; // textContent is safe: it never runs HTML
  msg.appendChild(body);

  // Show the web sources as a list of links (only real http/https links)
  const safeSources = sources.filter((source) => /^https?:\/\//i.test(source.url));
  if (safeSources.length > 0) {
    const box = document.createElement("div");
    box.className = "sources";

    const label = document.createElement("strong");
    label.textContent = "Sources:";

    const list = document.createElement("ul");
    safeSources.forEach((source) => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = source.url;
      link.textContent = source.title || source.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      item.appendChild(link);
      list.appendChild(item);
    });

    box.append(label, list);
    msg.appendChild(box);
  }

  chatWindow.appendChild(msg);

  // Scroll down so the newest message is visible
  chatWindow.scrollTop = chatWindow.scrollHeight;
  return msg;
}

/* ---------- Loading products ---------- */

/* Load product data from the JSON file */
async function loadProducts() {
  const response = await fetch("products.json");
  if (!response.ok) {
    throw new Error("Could not load products.json");
  }
  const data = await response.json();
  return data.products;
}

/* ---------- Saving selected products (localStorage) ---------- */

// Save the list of selected ids in the browser
function saveSelection() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(selectedIds));
}

// Read the saved ids from the browser (returns [] if nothing valid is saved)
function loadSelection() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(saved) ? saved : [];
  } catch (error) {
    return [];
  }
}

/* ---------- Product cards ---------- */

/* Create HTML for displaying product cards */
function displayProducts(products) {
  if (products.length === 0) {
    productsContainer.innerHTML = `
      <div class="placeholder-message">No products found in this category</div>
    `;
    return;
  }

  productsContainer.innerHTML = products
    .map((product) => {
      const isSelected = selectedIds.includes(product.id);

      return `
    <div class="product-card ${isSelected ? "selected" : ""}" data-id="${product.id}">
      <!-- The main part of the card is a button, so keyboard users can select too -->
      <button type="button" class="card-main" aria-pressed="${isSelected}">
        <img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}">
        <span class="product-info">
          <span class="product-name">${escapeHtml(product.name)}</span>
          <span class="product-brand">${escapeHtml(product.brand)}</span>
        </span>
      </button>

      <!-- Toggle button that shows or hides the description -->
      <button
        type="button"
        class="details-btn"
        aria-expanded="false"
        aria-controls="desc-${product.id}"
      >
        <i class="fa-solid fa-circle-info"></i> <span>Show details</span>
      </button>
      <p class="product-description" id="desc-${product.id}" hidden>
        ${escapeHtml(product.description)}
      </p>
    </div>
  `;
    })
    .join("");
}

// Make every card on the page match the selectedIds list
function syncCards() {
  const cards = productsContainer.querySelectorAll(".product-card");
  cards.forEach((card) => {
    const isSelected = selectedIds.includes(Number(card.dataset.id));
    card.classList.toggle("selected", isSelected);
    card.querySelector(".card-main").setAttribute("aria-pressed", isSelected);
  });
}

/* ---------- Selected products list ---------- */

function renderSelectedProducts() {
  // Turn the saved ids into full product objects
  const selected = allProducts.filter((product) =>
    selectedIds.includes(product.id)
  );

  if (selected.length === 0) {
    selectedProductsList.innerHTML = `<p class="empty-note">No products selected yet. Click a product card to add it.</p>`;
    clearAllBtn.hidden = true;
    return;
  }

  clearAllBtn.hidden = false;
  selectedProductsList.innerHTML = selected
    .map(
      (product) => `
    <div class="selected-item">
      <span>${escapeHtml(product.brand)}: ${escapeHtml(product.name)}</span>
      <button
        type="button"
        class="remove-btn"
        data-id="${product.id}"
        aria-label="Remove ${escapeHtml(product.name)}"
      >
        <i class="fa-solid fa-xmark"></i>
      </button>
    </div>
  `
    )
    .join("");
}

// Add the product if it isn't selected, remove it if it is
function toggleProduct(id) {
  if (selectedIds.includes(id)) {
    selectedIds = selectedIds.filter((selectedId) => selectedId !== id);
  } else {
    selectedIds.push(id);
  }
  updateSelection();
}

// Run this after any change to the selection
function updateSelection() {
  saveSelection();
  syncCards();
  renderSelectedProducts();
}

/* ---------- Events: products ---------- */

/* Work out which products to show, using the category AND the search box together */
function updateProductGrid() {
  const category = categoryFilter.value;
  const searchTerm = productSearch.value.trim().toLowerCase();

  // Nothing chosen and nothing typed yet: show the starting message
  if (category === "" && searchTerm === "") {
    productsContainer.innerHTML = `
      <div class="placeholder-message">
        Select a category or search to view products
      </div>
    `;
    searchStatus.textContent = "";
    return;
  }

  // Split the search into words. A product must contain ALL the words.
  const words = searchTerm.split(/\s+/).filter((word) => word !== "");

  /* filter() creates a new array containing only products that
     match the category (if one is chosen) and every search word */
  const filteredProducts = allProducts.filter((product) => {
    const matchesCategory = category === "" || product.category === category;

    // Search the name, brand, category, and description
    const text = `${product.name} ${product.brand} ${product.category} ${product.description}`.toLowerCase();
    const matchesSearch = words.every((word) => text.includes(word));

    return matchesCategory && matchesSearch;
  });

  displayProducts(filteredProducts);
  searchStatus.textContent = `${filteredProducts.length} product${filteredProducts.length === 1 ? "" : "s"} found`;
}

/* Update the grid when the category changes... */
categoryFilter.addEventListener("change", updateProductGrid);

/* ...and as the user types in the search box */
productSearch.addEventListener("input", updateProductGrid);

/* One click listener for the whole grid (event delegation) */
productsContainer.addEventListener("click", (e) => {
  const card = e.target.closest(".product-card");
  if (!card) return;

  // Clicking inside the description text does nothing (so text can be read or copied)
  if (e.target.closest(".product-description")) return;

  // "Show details" button: show or hide the description
  const detailsBtn = e.target.closest(".details-btn");
  if (detailsBtn) {
    const description = card.querySelector(".product-description");
    const isOpen = !description.hidden;
    description.hidden = isOpen; // flip it
    detailsBtn.setAttribute("aria-expanded", !isOpen);
    detailsBtn.querySelector("span").textContent = isOpen
      ? "Show details"
      : "Hide details";
    return;
  }

  // Anywhere else on the card: select or unselect the product
  toggleProduct(Number(card.dataset.id));
});

/* Remove a single product using the X button in the Selected Products list */
selectedProductsList.addEventListener("click", (e) => {
  const removeBtn = e.target.closest(".remove-btn");
  if (!removeBtn) return;

  const id = Number(removeBtn.dataset.id);
  selectedIds = selectedIds.filter((selectedId) => selectedId !== id);
  updateSelection();
});

/* Clear every selection at once */
clearAllBtn.addEventListener("click", () => {
  selectedIds = [];
  updateSelection();
});

/* ---------- Talking to the AI (through the Cloudflare Worker) ---------- */

/* Send a message to the AI and show the reply.
   content is the text sent to the AI. */
async function sendToAI(content) {
  if (isLoading) return;
  isLoading = true;
  sendBtn.disabled = true;
  generateBtn.disabled = true;

  // Add the message to the history so the AI remembers it
  messages.push({ role: "user", content: content });
  trimHistory();

  // Temporary message while we wait
  const thinking = addMessage("ai", "Thinking…");
  thinking.classList.add("thinking");

  try {
    // Send the whole conversation to the Worker (which calls OpenAI)
    const response = await fetch(WORKER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: messages }),
    });

    const data = await response.json();

    // If OpenAI sent back an error, show it clearly
    if (!response.ok || data.error) {
      throw new Error(data.error?.message || `Request failed (${response.status})`);
    }

    // Read the reply and show it, with the web sources the Worker found (if any)
    const reply = data.choices[0].message.content;
    thinking.remove();
    addMessage("ai", reply, data.citations || []);

    // Save the reply so the AI remembers it next time
    messages.push({ role: "assistant", content: reply });
    trimHistory();
  } catch (error) {
    console.error(error);
    thinking.remove();
    addMessage("ai", "Sorry, something went wrong. Please try again in a moment.");

    // Remove the failed message so the history stays clean
    messages.pop();
  } finally {
    isLoading = false;
    sendBtn.disabled = false;
    generateBtn.disabled = false;
    userInput.focus();
  }
}

/* ---------- Events: chat ---------- */

/* Generate Routine button */
generateBtn.addEventListener("click", () => {
  // Collect ONLY the selected products
  const selected = allProducts.filter((product) =>
    selectedIds.includes(product.id)
  );

  if (selected.length === 0) {
    addMessage("ai", "Please select at least one product first, then click Generate Routine.");
    return;
  }

  // Keep only the fields the AI needs
  const productData = selected.map((product) => ({
    name: product.name,
    brand: product.brand,
    category: product.category,
    description: product.description,
  }));

  // Short message shown in the chat for the user...
  addMessage(
    "user",
    `Generate a routine with my ${selected.length} selected product${selected.length === 1 ? "" : "s"}.`
  );

  // ...and the full message (with the JSON) that is sent to the AI
  const prompt = `Please create a personalized routine using only these selected products:\n\n${JSON.stringify(productData, null, 2)}`;
  sendToAI(prompt);
});

/* Chat form: follow-up questions */
chatForm.addEventListener("submit", (e) => {
  e.preventDefault(); // stop the page from reloading

  const text = userInput.value.trim();
  if (text === "" || isLoading) return;

  addMessage("user", text);
  userInput.value = "";
  sendToAI(text);
});

/* ---------- Right-to-left (RTL) support ---------- */

// Decide the starting direction: a saved choice, or the browser's language
function getStartingDirection() {
  try {
    const saved = localStorage.getItem(DIRECTION_KEY);
    if (saved === "rtl" || saved === "ltr") return saved;
  } catch (error) {
    // localStorage not available: ignore and use the browser language
  }

  const language = (navigator.language || "en").slice(0, 2).toLowerCase();
  return RTL_LANGUAGES.includes(language) ? "rtl" : "ltr";
}

// Set dir on the <html> element. The CSS then flips the whole page.
function setDirection(direction) {
  document.documentElement.dir = direction;
  dirToggle.setAttribute("aria-pressed", direction === "rtl");

  try {
    localStorage.setItem(DIRECTION_KEY, direction);
  } catch (error) {
    // not saving is fine
  }
}

dirToggle.addEventListener("click", () => {
  const isRtl = document.documentElement.dir === "rtl";
  setDirection(isRtl ? "ltr" : "rtl");
});

/* ---------- Start the page ---------- */

async function init() {
  // Apply the starting text direction
  setDirection(getStartingDirection());

  // Show a placeholder until the user selects a category or searches
  updateProductGrid();

  // Greeting in the chat
  addMessage(
    "ai",
    "👋 Hello! Choose some products above and click Generate Routine, or ask me anything about skincare, haircare, makeup, or fragrance."
  );

  try {
    allProducts = await loadProducts();
  } catch (error) {
    console.error(error);
    productsContainer.innerHTML = `
      <div class="placeholder-message">
        Sorry, the products could not be loaded. Make sure products.json is in the same folder as index.html and that you are using Live Server.
      </div>
    `;
    return;
  }

  // Bring back the saved selection (ignore ids that no longer exist)
  selectedIds = loadSelection().filter((id) =>
    allProducts.some((product) => product.id === id)
  );
  renderSelectedProducts();

  // Browsers sometimes restore the dropdown or search box after a reload,
  // so draw the grid again now that the products are loaded
  updateProductGrid();
}

init();