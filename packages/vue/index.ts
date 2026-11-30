import { defineComponent, h, ref, provide, inject, onMounted, onBeforeUnmount } from 'vue'
import { initAbby, AbbyClient, getVariant, getFeatureFlag, getRemoteConfig, trackAction } from '@tryabby/core'

interface AbbyProviderProps {
  projectId: string
  environmentId: string
  apiKey: string
}

const ABBY_SYMBOL = Symbol('abbyClient')

const AbbyProvider = defineComponent({
  name: 'AbbyProvider',
  props: {
    projectId: { type: String, required: true },
    environmentId: { type: String, required: true },
    apiKey: { type: String, required: true }
  },
  setup(props, { slots }) {
    const abbyClient = ref<AbbyClient | null>(null)
    
    onMounted(() => {
      abbyClient.value = initAbby({
        projectId: props.projectId,
        environmentId: props.environmentId,
        apiKey: props.apiKey
      })
    })
    
    onBeforeUnmount(() => {
      if (abbyClient.value && typeof abbyClient.value.destroy === 'function') {
        abbyClient.value.destroy()
      }
    })

    provide(ABBY_SYMBOL, abbyClient)
    
    return () => slots.default ? slots.default() : h('div')
  }
})

const useAbby = (experimentName?: string) => {
  const abbyClient = inject<any>(ABBY_SYMBOL, ref(null))
  const variant = ref('control')
  
  onMounted(() => {
    if (abbyClient.value && experimentName) {
      const v = getVariant(abbyClient.value, experimentName)
      if (v) variant.value = v
    }
  })

  const onAct = (action: string, data?: Record<string, any>) => {
    if (abbyClient.value) {
      trackAction(abbyClient.value, action, data)
    } else {
      console.log(`Tracking action: ${action}`, data)
    }
  }
  
  return { variant, onAct }
}

const useFeatureFlag = (flagName: string) => {
  const abbyClient = inject<any>(ABBY_SYMBOL, ref(null))
  const flagValue = ref(false)

  onMounted(() => {
    if (abbyClient.value) {
      flagValue.value = getFeatureFlag(abbyClient.value, flagName)
    }
  })

  return flagValue
}

const useRemoteConfig = (configName: string) => {
  const abbyClient = inject<any>(ABBY_SYMBOL, ref(null))
  const configValue = ref({})

  onMounted(() => {
    if (abbyClient.value) {
      configValue.value = getRemoteConfig(abbyClient.value, configName)
    }
  })

  return configValue
}

export {
  AbbyProvider,
  useAbby,
  useFeatureFlag,
  useRemoteConfig
}