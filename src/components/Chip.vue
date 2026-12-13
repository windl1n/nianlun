<script setup lang="ts">
import { Icon } from '../ui/icons'
defineProps<{ item: { color: string; icon: string }; small?: boolean }>()
</script>
<template>
  <span class="nl-chip" :class="['tone-' + item.color, { sm: small }]"><Icon :name="item.icon" /></span>
</template>
