<script setup lang="ts">
import { failure, busy, discardConflict } from '../ui/store'
</script>
<template>
  <div v-if="failure" class="nl-error-card" role="alert">
    <span>{{ failure.message }}</span>
    <button type="button" class="nl-link" v-if="failure.retry" :disabled="busy" @click="failure.retry">
      重试
    </button>
    <button
      type="button"
      class="nl-link"
      v-if="failure.saveCopy"
      :disabled="busy"
      @click="failure.saveCopy"
    >
      将草稿另存为新记录
    </button>
    <button type="button" class="nl-link" v-if="failure.conflict" @click="discardConflict">
      放弃草稿并刷新
    </button>
  </div>
</template>
