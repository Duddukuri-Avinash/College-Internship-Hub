'use client'

import { useState } from 'react'
import { toast } from 'sonner'

import { AuthFlow, type AuthScreen, type RegisteredStudent } from '@/components/auth/auth-flow'
import type { AuthProfile } from '@/lib/mssql/auth'

export default function AdminLoginPage() {
  const [screen, setScreen] = useState<AuthScreen>('login')
  const [registered, setRegistered] = useState<RegisteredStudent | null>(null)

  function handleAuthenticated(profile: AuthProfile) {
    if (profile.role !== 'admin') {
      toast.error('This account does not have administrator access.')
      return
    }

    window.location.replace('/')
  }

  return (
    <AuthFlow
      adminOnly
      screen={screen}
      setScreen={setScreen}
      registered={registered}
      setRegistered={setRegistered}
      initialFaculty={null}
      onAuthenticated={handleAuthenticated}
    />
  )
}
