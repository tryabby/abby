import { createApp, defineComponent, h, ref, onMounted, onBeforeUnmount } from 'vue'
import { initAbby, AbbyClient, getVariant, getFeatureFlag, getRemoteConfig, trackAction } from '@tryabby/core'

interface AbbyProviderProps {
  projectId: string
  environmentId: string
  apiKey: string
}

const AbbyProvider = defineComponent({
  name: 'AbbyProvider',
  props: AbbyProviderProps,
  setup(props) {
    const abbyClient = ref<AbbyClient | null>(null)
    
    onMounted(() => {
      abbyClient.value = initAbby({
        projectId: props.projectId,
        environmentId: props.environmentId,
        apiKey: props.apiKey
      })
    })
    
    onBeforeUnmount(() => {
      if (abbyClient.value) {
        abbyClient.value.destroy()
      }
    })
    
    return () => h('div', { style: { display: 'none' } })
  }
})

const useAbby = () => {
  const abbyClient = ref<AbbyClient | null>(null)
  
  // In a real implementation, this would be retrieved from context
  // For demonstration purposes, we'll use a mock implementation
  const variant = ref('control')
  const onAct = (action: string, data?: Record<string, any>) => {
    // In a real implementation, this would call trackAction
    console.log(`Tracking action: ${action}`, data)
  }
  
  return { variant, onAct }
}

const useFeatureFlag = (flagName: string) => {
  // In a real implementation, this would call getFeatureFlag
  return ref(true)
}

const useRemoteConfig = (configName: string) => {
  // In a real implementation, this would call getRemoteConfig
  return ref({ key: 'value' })
}

export {
  AbbyProvider,
  useAbby,
  useFeatureFlag,
  useRemoteConfig
}