<script setup lang="ts">
import { shapes, type Activity } from '../domain/model'
import { Icon } from '../ui/icons'
import { shapeLabels as labels } from '../ui/appearance'
defineProps<{ name: string }>()
const value = defineModel<Activity['icon']>({ required: true })
</script>
<template>
  <div class="nl-icon-pick" aria-label="选择图标">
    <label v-for="(shape, i) in shapes" :key="shape" :aria-label="labels[i]">
      <input type="radio" :name="name" :aria-label="labels[i]" :value="shape" v-model="value" /><Icon
        :name="shape"
      />
    </label>
  </div>
</template>
