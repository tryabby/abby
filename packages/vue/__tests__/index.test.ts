import { describe, it, expect, vi } from 'vitest'
import { AbbyProvider, useAbby, useFeatureFlag, useRemoteConfig } from '../index'

describe('Vue Integration', () => {
  it('should create AbbyProvider', () => {
    const provider = AbbyProvider
    expect(provider).toBeDefined()
    expect(provider.name).toBe('AbbyProvider')
  })

  describe('useAbby', () => {
    it('should return variant and onAct', () => {
      const { variant, onAct } = useAbby()
      expect(variant).toBeDefined()
      expect(onAct).toBeDefined()
      expect(typeof onAct).toBe('function')
    })
  })

  describe('useFeatureFlag', () => {
    it('should return feature flag value', () => {
      const flagValue = useFeatureFlag('test-flag')
      expect(flagValue).toBeDefined()
    })
  })

  describe('useRemoteConfig', () => {
    it('should return remote config value', () => {
      const configValue = useRemoteConfig('test-config')
      expect(configValue).toBeDefined()
    })
  })
})