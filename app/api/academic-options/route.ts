import { NextResponse } from 'next/server'

import { getAcademicOptions } from '@/lib/server/academic-options'

export async function GET() {
  try {
    return NextResponse.json({
      ...await getAcademicOptions(),
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Academic options could not be loaded.' }, { status: 500 })
  }
}
