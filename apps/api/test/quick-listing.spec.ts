import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { quickListingConversationSchema } from "@reboxe/shared";
import { suggestQuickListing } from "../src/platform/ai/quick-listing";

const turns = [{ message: "Bán đầm hoa 140k, trước mua 250k. Đã mặc vài lần." }];
const categories = [{ id: "fashion", name: "Thời trang" }];
const draft = {
  title: "Đầm hoa", price: 140000, categoryId: "fashion",
  conditionGrade: "FAIR", conditionNotes: "Đã mặc vài lần"
};

function mockMessage(output: unknown) {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
    content: [{ type: "text", text: JSON.stringify(output) }], stop_reason: "end_turn"
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("quick listing assistant", () => {
  beforeEach(() => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://ai.example.test/");
    vi.stubEnv("ANTHROPIC_MODEL", "test-model");
    vi.stubEnv("GROQ_API_KEY", "");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("asks a follow-up for missing facts and passes later replies with their question", async () => {
    vi.stubEnv("GROQ_API_KEY", "groq-test-key");
    mockMessage(draft);
    const first = await suggestQuickListing({ turns }, categories);
    expect(first).toEqual({ draft, question: "Kiện này nặng khoảng bao nhiêu gam?" });

    const fetchMock = mockMessage({ ...draft, weightGram: 300 });
    const conversation = { turns: [...turns, { question: first.question!, message: "Tầm 300g" }] };
    await expect(suggestQuickListing(conversation, categories)).resolves.toEqual({
      draft: { ...draft, weightGram: 300 }, question: null
    });
    const [url, request] = fetchMock.mock.calls[0]!;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(url)).toBe("https://ai.example.test/v1/messages");
    expect(request?.redirect).toBe("error");
    const body = JSON.parse(String(request?.body));
    expect(body.model).toBe("test-model");
    expect(body.temperature).toBe(0);
    expect(body.max_tokens).toBe(2048);
    expect(JSON.parse(body.messages[0].content)).toEqual({ ...conversation, categories });
  });

  it("parses prose-wrapped fenced JSON and normalizes /v1 base URLs", async () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://ai.example.test/v1/");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
      content: [{ type: "text", text: `Kết quả:\n\`\`\`json\n${JSON.stringify(draft)}\n\`\`\`` }],
      stop_reason: "end_turn"
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(suggestQuickListing({ turns }, categories)).resolves.toEqual({
      draft,
      question: "Kiện này nặng khoảng bao nhiêu gam?"
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://ai.example.test/v1/messages");
  });

  it("sanitizes null/zero/short fields and maps Vietnamese category names without 503", async () => {
    mockMessage({
      title: "ab",
      description: "",
      categoryId: "thời trang",
      conditionGrade: "fair",
      conditionNotes: "Đã mặc vài lần, hơi sờn",
      price: 140000.4,
      weightGram: 0
    });

    await expect(suggestQuickListing({ turns }, categories)).resolves.toEqual({
      draft: {
        categoryId: "fashion",
        conditionGrade: "FAIR",
        conditionNotes: "Đã mặc vài lần, hơi sờn",
        price: 140000
      },
      question: "Bạn muốn đăng bán món gì?"
    });
  });

  it("omits reasoning_effort when GROQ_MODEL is a non-reasoning model", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("GROQ_API_KEY", "groq-test-key");
    vi.stubEnv("GROQ_MODEL", "llama-3.3-70b-versatile");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(draft) } }]
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(suggestQuickListing({ turns }, categories)).resolves.toMatchObject({ draft });
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.model).toBe("llama-3.3-70b-versatile");
    expect(body.temperature).toBe(0);
    expect("reasoning_effort" in body).toBe(false);
  });

  it("keeps the product when Groq only returns the newly stated price", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("GROQ_API_KEY", "groq-test-key");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
      choices: [{ finish_reason: "stop", message: { content: '{"price":2000000}' } }]
    }));
    vi.stubGlobal("fetch", fetchMock);
    const conversation = {
      previousDraft: { title: "Điện thoại", categoryId: "used-electronics" },
      turns: [
        { message: "t cần bán điện thoại này" },
        { question: "Bạn muốn đăng giá bao nhiêu?", message: "2tr" }
      ]
    };
    const electronics = [{ id: "used-electronics", name: "Đồ điện tử đã qua sử dụng" }];

    await expect(suggestQuickListing(quickListingConversationSchema.parse(conversation), electronics)).resolves.toEqual({
      draft: { ...conversation.previousDraft, price: 2_000_000 },
      question: "Món này còn mới hay đã qua sử dụng? Có lỗi hoặc thiếu gì không?"
    });
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(JSON.parse(body.messages[1].content).previousDraft).toEqual(conversation.previousDraft);
  });

  it("lets the seller retract and replace information in an existing draft", async () => {
    const conversation = {
      previousDraft: draft,
      turns: [...turns, { message: "Mình ghi nhầm, đầm sọc nhé. Giá thì chưa chốt." }]
    };
    mockMessage({ title: "Đầm sọc", clearFields: ["price"] });

    await expect(suggestQuickListing(conversation, categories)).resolves.toEqual({
      draft: { title: "Đầm sọc", categoryId: "fashion", conditionGrade: "FAIR", conditionNotes: "Đã mặc vài lần" },
      question: "Bạn muốn đăng giá bao nhiêu?"
    });
  });

  it("keeps the rewritten listing and asks about an uncertain product detail without saving the question", async () => {
    const description = "[CHI TIẾT]\nMàu sắc: Xanh navy\n\n[MÔ TẢ]\nMình pass chiếc áo sơ mi xanh navy, mới mặc hai lần. Cổ tay áo có một vết sờn nhỏ.";
    const shirt = {
      title: "Áo sơ mi xanh navy", description, categoryId: "fashion", conditionGrade: "FAIR",
      conditionNotes: "Mặc hai lần, cổ tay áo có một vết sờn nhỏ", price: 140000, weightGram: 300
    } as const;
    const conversation = { turns: [{ message: "Pass sơ mi xanh navy 140k, mặc hai lần, cổ tay hơi sờn. Kiện 300g. Mình không nhớ size M hay L." }] };
    mockMessage({ ...shirt, clarificationQuestion: "Bạn xem giúp mình size ghi trên nhãn áo nhé?" });

    const result = await suggestQuickListing(conversation, categories);
    expect(result).toEqual({ draft: shirt, question: "Bạn xem giúp mình size ghi trên nhãn áo nhé?" });

    const updatedDescription = description.replace("Xanh navy\n", "Xanh navy\nKích cỡ: L\n");
    mockMessage({ description: updatedDescription });
    await expect(suggestQuickListing({
      previousDraft: result.draft,
      turns: [...conversation.turns, { question: result.question!, message: "Mình xem nhãn rồi, size L nha." }]
    }, categories)).resolves.toEqual({ draft: { ...shirt, description: updatedDescription }, question: null });
  });

  it("asks about missing required details before optional product facts", async () => {
    const conditionNotes = "Hộp ngoài móp nhẹ, chưa kiểm tra sản phẩm bên trong";
    mockMessage({ title: "Đầm hoa", categoryId: "fashion", price: 140000, conditionNotes, clarificationQuestion: "Bạn biết đầm có size gì không?" });

    await expect(suggestQuickListing({ turns: [{ message: `Đầm hoa 140k. ${conditionNotes}.` }] }, categories)).resolves.toEqual({
      draft: { title: "Đầm hoa", categoryId: "fashion", price: 140000, conditionNotes },
      question: "Món này còn mới hay đã qua sử dụng? Có lỗi hoặc thiếu gì không?"
    });
  });

  it("keeps the draft and asks for a corrected weight after a 200 OK response with 200 kg", async () => {
    const conversation = { turns: [...turns, { question: "Kiện này nặng khoảng bao nhiêu gam?", message: "nặng 200kg" }] };
    mockMessage({ ...draft, weightGram: 200_000 });
    const overweight = await suggestQuickListing(conversation, categories);
    expect(overweight).toEqual({
      draft,
      question: "REBOXE chỉ hỗ trợ kiện hàng tối đa 100 kg. Nếu bạn nhập nhầm, hãy gửi lại cân nặng đúng."
    });

    mockMessage({ ...draft, weightGram: 100_000 });
    await expect(suggestQuickListing({ turns: [...conversation.turns, { question: overweight.question!, message: "Mình nhập nhầm, cân lại là 100kg" }] }, categories)).resolves.toEqual({
      draft: { ...draft, weightGram: 100_000 }, question: null
    });
  });

  it("asks for a category when the provider suggests one outside the catalog", async () => {
    mockMessage({ ...draft, categoryId: "invented" });
    const result = await suggestQuickListing({ turns }, categories);
    expect(result.draft.categoryId).toBeUndefined();
    expect(result.question).toContain("danh mục");
  });

  it("rejects model output outside the draft schema and handles provider failure", async () => {
    mockMessage({ ...draft, shopId: "another-shop", status: "ACTIVE" });
    await expect(suggestQuickListing({ turns }, categories)).rejects.toMatchObject({ code: "AI_UNAVAILABLE", status: 503 });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 429 })));
    await expect(suggestQuickListing({ turns }, categories)).rejects.toMatchObject({ code: "AI_UNAVAILABLE", status: 503 });
  });

  it.each([
    ["a rate limit", () => new Response(null, { status: 429 })],
    ["malformed JSON", () => Response.json({ content: [{ type: "text", text: "{" }] })],
    ["an invalid draft", () => Response.json({ content: [{ type: "text", text: '{"price":"140k"}' }] })]
  ])("uses Groq after Anthropic returns %s", async (_, primaryResponse) => {
    vi.stubEnv("GROQ_API_KEY", " groq-test-key ");
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(primaryResponse())
      .mockResolvedValueOnce(Response.json({
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify(draft) } }]
      }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(suggestQuickListing({ turns }, categories)).resolves.toMatchObject({ draft });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://ai.example.test/v1/messages", "https://api.groq.com/openai/v1/chat/completions"
    ]);
    const request = fetchMock.mock.calls[1]?.[1];
    expect(new Headers(request?.headers).get("authorization")).toBe("Bearer groq-test-key");
    expect(new Headers(request?.headers).has("x-api-key")).toBe(false);
    expect(request?.redirect).toBe("error");
    const body = JSON.parse(String(request?.body));
    expect(body).toMatchObject({
      model: "openai/gpt-oss-120b",
      temperature: 0,
      reasoning_effort: "low",
      response_format: { type: "json_object" }
    });
    expect(body.messages.map(({ role }: { role: string }) => role)).toEqual(["system", "user"]);
    expect(JSON.parse(body.messages[1].content)).toEqual({ turns, categories });
  });

  it("returns 503 when both providers fail", async () => {
    vi.stubEnv("GROQ_API_KEY", "groq-test-key");
    const fetchMock = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new DOMException("Timed out", "TimeoutError"))
      .mockResolvedValueOnce(Response.json({
        choices: [{ finish_reason: "length", message: { content: JSON.stringify(draft) } }]
      }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(suggestQuickListing({ turns }, categories)).rejects.toMatchObject({ code: "AI_UNAVAILABLE", status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
