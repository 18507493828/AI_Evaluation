import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { llmJudgeGrader, ruleGrader, type GradeInput } from '@/lib/engine';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const auth = await requireUser();
  if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await req.json();
    const input: GradeInput = {
      prompt: String(body.prompt || ''),
      referenceAnswer: String(body.reference_answer || ''),
      outputText: String(body.output_text || ''),
      type: ['llm', 'agent', 'tool'].includes(body.type) ? body.type : 'llm',
      rubricNotes: String(body.rubric_notes || ''),
    };
    if (body.grader === 'llm') {
      const result = await llmJudgeGrader(input);
      return NextResponse.json(result);
    }
    return NextResponse.json(ruleGrader(input));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
