<script setup lang="ts">
import { Icon } from '../icons'
import { phaseIcon, statusText } from '../../domain/journal'
import type { Activity } from '../../domain/model'
defineProps<{ status: Activity['status'] }>()
</script>
<template>
  <span class="nl-phase" :data-phase="status"
    ><Icon :name="phaseIcon[status]" />{{ statusText[status] }}</span
  >
</template>
