import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigin = Deno.env.get("TP_APP_ORIGIN") ?? "";
const allowedOrigins = new Set([
  allowedOrigin,
  "http://localhost:3000",
]);

Deno.serve(async (req) => {
  const requestOrigin = req.headers.get("Origin");
  const responseOrigin = requestOrigin && allowedOrigins.has(requestOrigin)
    ? requestOrigin
    : allowedOrigin;
  const corsHeaders = {
    "Access-Control-Allow-Origin": responseOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

  let stage = "request_setup";
  try {
  if (!allowedOrigin) return json(503, { error: "TP_APP_ORIGIN is not configured." });
  if (requestOrigin && !allowedOrigins.has(requestOrigin)) return json(403, { error: "Origin is not allowed." });
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  stage = "read_environment";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const geminiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
  const model = Deno.env.get("GEMINI_MODEL") ?? "";
  const inputPriceRaw = Deno.env.get("GEMINI_INPUT_USD_PER_MILLION")?.trim() ?? "";
  const outputPriceRaw = Deno.env.get("GEMINI_OUTPUT_USD_PER_MILLION")?.trim() ?? "";
  const fxRaw = Deno.env.get("USD_TO_INR")?.trim() ?? "";
  const inputUsdPerMillion = Number(inputPriceRaw);
  const outputUsdPerMillion = Number(outputPriceRaw);
  const usdToInr = Number(fxRaw);
  if (!supabaseUrl || !anonKey || !serviceKey || !geminiKey || !model || !inputPriceRaw || !outputPriceRaw || !fxRaw || !Number.isFinite(inputUsdPerMillion) || inputUsdPerMillion <= 0 || !Number.isFinite(outputUsdPerMillion) || outputUsdPerMillion <= 0 || !Number.isFinite(usdToInr) || usdToInr <= 0) return json(503, { error: "Gemini service pricing/model configuration is incomplete or invalid." });

  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json(401, { error: "Authentication required." });
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  stage = "authenticate_user";
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json(401, { error: "Invalid session." });

  stage = "resolve_teacher";
  const { data: teacherUuid, error: teacherError } = await userClient.rpc("tp_current_teacher_uuid");
  if (teacherError || !teacherUuid) return json(403, { error: "The authenticated account is not a verified teacher." });

  let body: any;
  try {
    const rawBody = await req.text();
    if (rawBody.length > 16000) return json(413, { error: "Request is too large." });
    body = JSON.parse(rawBody);
  } catch { return json(400, { error: "Invalid request body." }); }
  const chapter = String(body?.chapter ?? "").trim();
  const topic = String(body?.topic ?? "").trim();
  const concepts = Array.isArray(body?.concepts) ? body.concepts.map((x: unknown) => String(x).trim()).filter(Boolean) : [];
  const className = String(body?.class_name ?? "").trim();
  const subjectName = String(body?.subject_name ?? "").trim();
  const sectionName = String(body?.section_name ?? "").trim();
  const assignmentId = String(body?.assignment_id ?? "").trim();
  const allowedQuestionTypes = new Set(["MCQ", "FILL_UPS", "TRUE_FALSE", "ONE_WORD"]);
  const questionTypes = Array.isArray(body?.question_types) ? body.question_types.map((value: unknown) => String(value).toUpperCase()) : [];
  if (questionTypes.length !== 2 || questionTypes.some((value: string) => !allowedQuestionTypes.has(value))) return json(400, { error: "Select a valid format for both Cross Questions." });
  if (!chapter || !topic || concepts.length < 3 || !className || !sectionName || !subjectName || !assignmentId) return json(400, { error: "Complete chapter, topic, three concepts and classroom details are required." });
  if ([chapter, topic, className, sectionName, subjectName, ...concepts].some((v: string) => v.length > 300) || concepts.length > 20) return json(400, { error: "Lesson context is too large." });
  if (new Set(concepts.map((x: string) => x.toLocaleLowerCase())).size < 3) return json(400, { error: "At least three unique concepts are required." });

  stage = "verify_teacher_assignment";
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: assignment, error: assignmentError } = await admin.from("teacher_classroom_assignments").select("id,teacher_uuid,is_active,class_name,section_name,subject_name").eq("id", assignmentId).eq("teacher_uuid", teacherUuid).eq("is_active", true).maybeSingle();
  if (assignmentError || !assignment || String(assignment.class_name) !== className || String(assignment.section_name) !== sectionName || String(assignment.subject_name) !== subjectName) return json(403, { error: "The selected classroom assignment could not be verified." });

  const prompt = `You are an experienced school teacher and assessment designer. Create exactly TWO classroom-appropriate Cross Questions for the teacher's Daily Log.

MANDATORY CLASS-STANDARD CALIBRATION:
- The selected class/grade is: ${className}. Treat this as the student's actual school standard, not merely a label. Calibrate vocabulary, sentence length, reading load, abstraction, examples, difficulty, expected prior knowledge and reasoning demand to this exact class.
- Do not write a question suitable for a higher class and do not oversimplify it for a lower class. For example, the same topic such as Nouns must be assessed differently for Class 4, Class 5 and Class 6 according to the expected progression of that class.
- Do not assume a generic age or curriculum beyond the supplied class, subject and lesson context. Do not introduce concepts that are not appropriate to the selected class.

MANDATORY LESSON-CONTEXT COVERAGE:
- Use the supplied Chapter and Topic as the lesson boundary.
- The teacher has supplied ${concepts.length} mandatory concepts/subtopics. Use the complete supplied list: ${concepts.join('; ')}.
- Both questions must be grounded in this chapter, topic and subtopic list. Across the TWO questions collectively, assess every supplied subtopic at least once. Do not silently omit the third, fourth or fifth subtopic when supplied. When there are four or five subtopics, combine related subtopics naturally in one or both questions so the pair collectively covers all of them. Do not invent extra subtopics.
- At least three unique subtopics are mandatory; all supplied subtopics are relevant, not optional suggestions.

MANDATORY QUESTION FORMAT AND ORDER:
- Question 1 must be ${questionTypes[0]}; Question 2 must be ${questionTypes[1]}. These selections are mandatory. Do not substitute, reorder or return more/fewer than two questions. All 16 ordered pairs, including repeated types, are valid.
- Return JSON only with shape {"questions":[{"question_type":"${questionTypes[0]}","question_text":"...","covered_concepts":["exact supplied subtopic name"],"options":["...","...","...","..."],"correct_index":0,"accepted_answers":[]},{"question_type":"${questionTypes[1]}","question_text":"...","covered_concepts":["exact supplied subtopic name"],"options":["...","...","...","..."],"correct_index":0,"accepted_answers":[]}]}. For each question, covered_concepts must list only the exact supplied subtopic names that are genuinely assessed by that question.
- Each question must be independently answerable, clear, age/class-appropriate and assess understanding rather than trivia. Avoid duplicate or near-duplicate questions.
- MCQ requires exactly four distinct nonblank options and correct_index 0-3. Distractors must be plausible for this class.
- TRUE_FALSE requires correct_index 0 or 1 and must not depend on ambiguous wording.
- FILL_UPS requires a complete sentence containing exactly one answer phrase and accepted_answers with exactly that one phrase; the answer phrase must appear as a whole word/phrase in the sentence so existing student-side masking can hide it.
- ONE_WORD requires accepted_answers with one or more valid one-word answers.
- Do not generate images, explanations or markdown.

AUTHORITATIVE CONTEXT:
Class/Grade: ${className}
Section: ${sectionName}
Subject: ${subjectName}
Chapter: ${chapter}
Topic: ${topic}
All mandatory concepts/subtopics (${concepts.length}): ${concepts.map((value: string, index: number) => `${index + 1}. ${value}`).join(' | ')}
Question 1 type: ${questionTypes[0]}
Question 2 type: ${questionTypes[1]}

Before returning JSON, silently verify that (1) the difficulty and language fit ${className}, (2) both questions follow the selected types and order, and (3) every listed subtopic is represented across the pair.`;

  // Count the actual prompt before reserving. Reserve for the full 1,200-token
  // output ceiling with a 2x safety margin; no Gemini generation occurs if count
  // or reservation fails.
  stage = "gemini_count_tokens";
  const countController = new AbortController();
  const countTimeout = setTimeout(() => countController.abort(), 15000);
  let countResponse: Response;
  try {
    countResponse = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:countTokens?key=${encodeURIComponent(geminiKey)}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: countController.signal,
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }] }),
    });
  } catch {
    return json(502, { error: "Gemini token estimation timed out or failed. Please use manual question entry." });
  } finally {
    clearTimeout(countTimeout);
  }
  if (!countResponse.ok) return json(502, { error: "Unable to estimate request cost safely. Please use manual question entry." });
  stage = "parse_gemini_token_count";
  const countResult: any = await countResponse.json();
  const estimatedInputTokens = Number(countResult?.totalTokens);
  if (!Number.isFinite(estimatedInputTokens) || estimatedInputTokens < 1) return json(502, { error: "Gemini token estimate was unavailable. Please use manual question entry." });
  const estimatedCostInr = ((estimatedInputTokens * inputUsdPerMillion + 2400 * outputUsdPerMillion) / 1_000_000) * usdToInr * 2;
  const reservePaise = Math.max(1, Math.ceil(estimatedCostInr * 100));
  const reservationId = crypto.randomUUID();
  stage = "reserve_monthly_budget";
  const reserve = await admin.rpc("tp_gemini_reserve_daily_log_budget_v8", { p_reservation_id: reservationId, p_reserve_paise: reservePaise });
  if (reserve.error || reserve.data !== true) return json(429, { error: "The monthly AI budget has been reached or is temporarily unavailable. Please enter questions manually." });

  let budgetSettled = false;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);
    let response: Response;
    try {
      stage = "gemini_generate_content";
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.35, maxOutputTokens: 1200 } }),
      });
    } finally {
      clearTimeout(timeoutId);
    }
    if (!response.ok) throw new Error(`Gemini request failed (${response.status}).`);
    stage = "parse_gemini_response";
    const result: any = await response.json();
    const raw = result?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.questions) || parsed.questions.length !== 2) throw new Error("Gemini did not return exactly two questions.");
    // Require explicit per-question coverage declarations and verify their union
    // against every teacher-supplied subtopic. This catches omissions from the
    // model's structured response before any draft reaches the teacher UI.
    const conceptKey = (value: string) => value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLocaleLowerCase();
    const suppliedConcepts = new Map(concepts.map((value: string) => [conceptKey(value), value]));
    const coveredConceptKeys = new Set<string>();
    for (const [index, question] of parsed.questions.entries()) {
      if (!Array.isArray(question?.covered_concepts) || question.covered_concepts.length === 0) {
        throw new Error(`Gemini Question ${index + 1} did not declare its covered subtopics. Please regenerate.`);
      }
      for (const rawConcept of question.covered_concepts) {
        const key = conceptKey(String(rawConcept ?? ""));
        if (!key || !suppliedConcepts.has(key)) throw new Error(`Gemini Question ${index + 1} declared a subtopic that was not supplied by the teacher.`);
        coveredConceptKeys.add(key);
      }
    }
    if (coveredConceptKeys.size !== suppliedConcepts.size) throw new Error("Gemini did not cover every supplied subtopic across the two questions. Please regenerate.");
    const questions = parsed.questions.map((q: any, index: number) => {
      const questionType = String(q.question_type ?? "").toUpperCase();
      if (questionType !== questionTypes[index]) throw new Error(`Gemini returned the wrong type for Question ${index + 1}.`);
      const questionText = String(q.question_text ?? "").trim();
      if (!questionText) throw new Error(`Gemini Question ${index + 1} has no question text.`);
      if (questionText.length > 1000) throw new Error(`Gemini Question ${index + 1} is too long.`);
      const options = Array.isArray(q.options) ? q.options.map((value: unknown) => String(value).trim()) : [];
      const acceptedAnswers = Array.isArray(q.accepted_answers) ? q.accepted_answers.map((value: unknown) => String(value).trim()).filter(Boolean) : [];
      if (options.some((value: string) => value.length > 300) || acceptedAnswers.some((value: string) => value.length > 200)) throw new Error(`Gemini Question ${index + 1} contains an answer field that is too long.`);
      const correctIndex = q.correct_index === null || q.correct_index === undefined ? null : Number(q.correct_index);
      if (questionType === "MCQ" && (options.length !== 4 || options.some((value: string) => !value) || new Set(options.map((value: string) => value.toLocaleLowerCase())).size !== 4 || !Number.isInteger(correctIndex) || (correctIndex as number) < 0 || (correctIndex as number) > 3)) throw new Error(`Gemini Question ${index + 1} failed MCQ validation.`);
      if (questionType === "TRUE_FALSE" && ![0, 1].includes(correctIndex as number)) throw new Error(`Gemini Question ${index + 1} failed True/False validation.`);
      if (questionType === "FILL_UPS") {
        if (acceptedAnswers.length !== 1) throw new Error(`Gemini Question ${index + 1} failed Fill-ups masking validation.`);
        const escapedAnswer = acceptedAnswers[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const answerBoundary = new RegExp(`(^|[^\\p{L}\\p{N}_])${escapedAnswer}(?=$|[^\\p{L}\\p{N}_])`, "iu");
        const occurrences = [...questionText.matchAll(new RegExp(`(^|[^\\p{L}\\p{N}_])${escapedAnswer}(?=$|[^\\p{L}\\p{N}_])`, "giu"))].length;
        if (occurrences !== 1 || !answerBoundary.test(questionText)) throw new Error(`Gemini Question ${index + 1} answer is not uniquely maskable in its sentence.`);
      }
      if (questionType === "ONE_WORD" && (!acceptedAnswers.length || acceptedAnswers.some((value: string) => value.split(/\s+/u).length !== 1) || new Set(acceptedAnswers.map((value: string) => value.toLocaleLowerCase())).size !== acceptedAnswers.length)) throw new Error(`Gemini Question ${index + 1} failed One-word validation.`);
      return { question_type: questionType, question_text: questionText, options, correct_index: correctIndex, accepted_answers: acceptedAnswers };
    });
    const normalizedQuestionTexts = questions.map((q: any) => String(q.question_text).normalize("NFKC").replace(/\s+/gu, " ").trim().toLocaleLowerCase());
    if (new Set(normalizedQuestionTexts).size !== 2) throw new Error("Gemini returned duplicate Cross Questions.");
    stage = "validate_usage_metadata";
    const usage = result?.usageMetadata;
    const promptRaw = usage?.promptTokenCount;
    const candidateRaw = usage?.candidatesTokenCount;
    const totalRaw = usage?.totalTokenCount;
    const toolUseRaw = usage?.toolUsePromptTokenCount;
    const thoughtsRaw = usage?.thoughtsTokenCount;

    const isValidTokenCount = (value: unknown, minimum = 0) =>
      typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;

    if (
      !usage ||
      !isValidTokenCount(promptRaw, 1) ||
      !isValidTokenCount(candidateRaw, 0) ||
      !isValidTokenCount(totalRaw, 1) ||
      (toolUseRaw !== undefined && !isValidTokenCount(toolUseRaw, 0)) ||
      (thoughtsRaw !== undefined && !isValidTokenCount(thoughtsRaw, 0))
    ) {
      throw new Error("Gemini usage metadata was incomplete or invalid; the reserved estimate will be charged for safety.");
    }

    const promptTokens = promptRaw as number;
    const candidateTokens = candidateRaw as number;
    const totalTokens = totalRaw as number;
    const toolUsePromptTokens = toolUseRaw === undefined ? 0 : toolUseRaw as number;

    // Google documents thoughtsTokenCount as optional ("if applicable").
    // If omitted, infer its value only from the provider's totalTokenCount.
    // This avoids treating a legitimate zero-thought response as malformed,
    // while still charging every token reported in the total.
    const minimumReportedTotal = promptTokens + candidateTokens + toolUsePromptTokens;
    if (totalTokens < minimumReportedTotal) {
      throw new Error("Gemini usage metadata was inconsistent; the reserved estimate will be charged for safety.");
    }

    const thoughtsTokens = thoughtsRaw === undefined
      ? totalTokens - minimumReportedTotal
      : thoughtsRaw as number;

    if (
      thoughtsTokens > 1200 ||
      candidateTokens > 1200 ||
      totalTokens !== minimumReportedTotal + thoughtsTokens
    ) {
      throw new Error("Gemini usage metadata totals did not reconcile; the reserved estimate will be charged for safety.");
    }

    const inputTokens = promptTokens + toolUsePromptTokens;
    const outputTokens = candidateTokens + thoughtsTokens;
    const actualPaise = Math.max(1, Math.ceil(((inputTokens * inputUsdPerMillion + outputTokens * outputUsdPerMillion) / 1_000_000) * usdToInr * 100));
    stage = "settle_actual_budget";
    const settle = await admin.rpc("tp_gemini_settle_daily_log_budget_v8", { p_reservation_id: reservationId, p_actual_paise: actualPaise });
    if (settle.error || settle.data !== true) throw new Error("Budget reconciliation failed; AI generation is temporarily unavailable.");
    budgetSettled = true;
    return json(200, { questions, usage: { prompt_tokens: promptTokens, tool_use_prompt_tokens: toolUsePromptTokens, candidate_tokens: candidateTokens, thoughts_tokens: thoughtsTokens, input_tokens: inputTokens, output_tokens: outputTokens, total_tokens: totalTokens } });
  } catch (error) {
    const failureStage = stage;
    const diagnosticMessage = error instanceof Error ? error.message : String(error);
    console.error("[tp-daily-log-gemini-v8] Generation pipeline failed", {
      stage,
      message: diagnosticMessage,
      name: error instanceof Error ? error.name : "UnknownError",
    });
    // A malformed/failed upstream response may still have incurred provider usage.
    // Conservatively charge the reserved estimate instead of releasing it as zero.
    if (!budgetSettled) {
      stage = "conservative_budget_settlement";
      const recovery = await admin.rpc("tp_gemini_settle_daily_log_budget_v8", {
        p_reservation_id: reservationId,
        p_actual_paise: reservePaise,
      });
      if (recovery.error || recovery.data !== true) {
        console.error("[tp-daily-log-gemini-v8] Conservative settlement failed", {
          message: recovery.error?.message ?? "Settlement RPC did not confirm success.",
        });
      }
    }
    return json(502, {
      error: "Gemini generation failed.",
      diagnostic_stage: failureStage,
      settlement_stage: stage,
      diagnostic_message: diagnosticMessage,
    });
  }
  } catch (error) {
    console.error("[tp-daily-log-gemini-v8] Unhandled request error", {
      stage,
      message: error instanceof Error ? error.message : String(error),
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return json(502, {
      error: "Gemini request failed unexpectedly.",
      diagnostic_stage: stage,
      diagnostic_message: error instanceof Error ? error.message : String(error),
    });
  }
});
