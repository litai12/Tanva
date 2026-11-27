-- Register ToAPIs MAGI-2 (model id: magi-2) video generation model.
--
-- Source: https://docs.toapis.com/docs/zh/api-reference/videos/magi-2/generation
-- Endpoint: POST /v1/videos/generations, poll GET /v1/videos/generations/{task_id}
-- Pricing: ToAPIs cost ¥0.56/s × 1.5 retail markup = ¥0.84/s (84 credits/s at 100 credits/CNY).
-- Billing applies per output second across all 3 modes; audio toggle and reference media do not add cost.
-- PostgreSQL, data-only, idempotent.

\set ON_ERROR_STOP on

BEGIN;

-- 1. Upsert canonical model metadata & structured params_def (SSOT for Seedance container dynamic catalog).
INSERT INTO models (
  model_name, description, icon, tags, vendor_id, endpoints, kind, status,
  sync_official, created_time, updated_time, name_rule, capabilities, params_def
)
SELECT
  'magi-2',
  'Magi 2',
  NULL,
  'toapis,video,dynamic-video',
  NULL,
  '/v1/videos/generations',
  'video',
  1,
  0,
  EXTRACT(EPOCH FROM NOW())::bigint,
  EXTRACT(EPOCH FROM NOW())::bigint,
  0,
  '["text_to_video","first_last_frame","multimodal_reference","reference_images","reference_videos","reference_audios","native_audio"]',
  $json$[
    {
      "key": "mode",
      "type": "enum",
      "label": "模式",
      "default": "text_to_video",
      "options": [
        {"value": "text_to_video", "label": "文生视频"},
        {"value": "first_frame_image_to_video", "label": "首尾帧生视频"},
        {"value": "reference_to_video", "label": "全能参考生视频"}
      ]
    },
    {
      "key": "duration",
      "type": "number",
      "label": "时长",
      "default": 5,
      "min": 4,
      "max": 30,
      "step": 1
    },
    {
      "key": "resolution",
      "type": "enum",
      "label": "分辨率",
      "default": "1080p",
      "options": [
        {"value": "1080p", "label": "1080P"}
      ]
    },
    {
      "key": "aspect_ratio",
      "type": "enum",
      "label": "画幅",
      "default": "16:9",
      "options": [
        {"value": "21:9", "label": "21:9"},
        {"value": "16:9", "label": "16:9"},
        {"value": "4:3", "label": "4:3"},
        {"value": "1:1", "label": "1:1"},
        {"value": "3:4", "label": "3:4"},
        {"value": "9:16", "label": "9:16"}
      ]
    },
    {
      "key": "generate_audio",
      "type": "boolean",
      "label": "生成音频",
      "default": true
    },
    {
      "key": "inputs",
      "type": "object",
      "metadata": {
        "maxImages": 10,
        "maxVideos": 5,
        "maxAudios": 5,
        "modeRules": {
          "text_to_video": {
            "handles": ["text"],
            "maxImages": 0,
            "maxVideos": 0,
            "maxAudios": 0,
            "promptRequired": true
          },
          "first_frame_image_to_video": {
            "handles": ["text", "image", "image-2"],
            "minImages": 1,
            "maxImages": 2,
            "maxVideos": 0,
            "maxAudios": 0,
            "promptRequired": true
          },
          "reference_to_video": {
            "handles": ["text", "image", "video", "audio"],
            "minMedia": 1,
            "maxImages": 10,
            "maxVideos": 5,
            "maxAudios": 5,
            "promptRequired": true
          }
        }
      }
    },
    {
      "key": "billing",
      "type": "object",
      "metadata": {
        "billingMode": "linear_by_duration_and_resolution",
        "currency": "CNY",
        "cnyPerSecondByResolution": {
          "1080p": 0.84
        },
        "creditsPerYuan": 100,
        "audioAffectsBilling": false,
        "refVideoAffectsBilling": false
      }
    }
  ]$json$
WHERE NOT EXISTS (
  SELECT 1 FROM models WHERE model_name = 'magi-2' AND deleted_at IS NULL
);

UPDATE models
SET
  description  = COALESCE(NULLIF(description, ''), 'Magi 2'),
  tags         = 'toapis,video,dynamic-video',
  endpoints    = '/v1/videos/generations',
  kind         = 'video',
  status       = 1,
  capabilities = '["text_to_video","first_last_frame","multimodal_reference","reference_images","reference_videos","reference_audios","native_audio"]',
  params_def   = $json$[
    {
      "key": "mode",
      "type": "enum",
      "label": "模式",
      "default": "text_to_video",
      "options": [
        {"value": "text_to_video", "label": "文生视频"},
        {"value": "first_frame_image_to_video", "label": "首尾帧生视频"},
        {"value": "reference_to_video", "label": "全能参考生视频"}
      ]
    },
    {
      "key": "duration",
      "type": "number",
      "label": "时长",
      "default": 5,
      "min": 4,
      "max": 30,
      "step": 1
    },
    {
      "key": "resolution",
      "type": "enum",
      "label": "分辨率",
      "default": "1080p",
      "options": [
        {"value": "1080p", "label": "1080P"}
      ]
    },
    {
      "key": "aspect_ratio",
      "type": "enum",
      "label": "画幅",
      "default": "16:9",
      "options": [
        {"value": "21:9", "label": "21:9"},
        {"value": "16:9", "label": "16:9"},
        {"value": "4:3", "label": "4:3"},
        {"value": "1:1", "label": "1:1"},
        {"value": "3:4", "label": "3:4"},
        {"value": "9:16", "label": "9:16"}
      ]
    },
    {
      "key": "generate_audio",
      "type": "boolean",
      "label": "生成音频",
      "default": true
    },
    {
      "key": "inputs",
      "type": "object",
      "metadata": {
        "maxImages": 10,
        "maxVideos": 5,
        "maxAudios": 5,
        "modeRules": {
          "text_to_video": {
            "handles": ["text"],
            "maxImages": 0,
            "maxVideos": 0,
            "maxAudios": 0,
            "promptRequired": true
          },
          "first_frame_image_to_video": {
            "handles": ["text", "image", "image-2"],
            "minImages": 1,
            "maxImages": 2,
            "maxVideos": 0,
            "maxAudios": 0,
            "promptRequired": true
          },
          "reference_to_video": {
            "handles": ["text", "image", "video", "audio"],
            "minMedia": 1,
            "maxImages": 10,
            "maxVideos": 5,
            "maxAudios": 5,
            "promptRequired": true
          }
        }
      }
    },
    {
      "key": "billing",
      "type": "object",
      "metadata": {
        "billingMode": "linear_by_duration_and_resolution",
        "currency": "CNY",
        "cnyPerSecondByResolution": {
          "1080p": 0.84
        },
        "creditsPerYuan": 100,
        "audioAffectsBilling": false,
        "refVideoAffectsBilling": false
      }
    }
  ]$json$,
  updated_time = EXTRACT(EPOCH FROM NOW())::bigint
WHERE model_name = 'magi-2' AND deleted_at IS NULL;

-- 2. Register magi-2 on all existing ToAPIs type=59 channels (toapis.com / toapis.xyz / toapis.cn).
UPDATE channels c
SET models = concat_ws(',', NULLIF(trim(both ',' FROM COALESCE(c.models, '')), ''), 'magi-2')
WHERE c.type = 59
  AND lower(regexp_replace(c.base_url, '/+$', '')) IN ('https://toapis.com', 'https://toapis.xyz', 'https://toapis.cn')
  AND NOT EXISTS (
    SELECT 1
    FROM unnest(string_to_array(COALESCE(c.models, ''), ',')) AS entry(name)
    WHERE lower(trim(entry.name)) = 'magi-2'
  );

-- 3. Seed routing abilities for every group on ToAPIs channels. Preserve existing admin toggles on re-run.
INSERT INTO abilities ("group", model, channel_id, enabled, priority, weight, tag)
SELECT DISTINCT
  trim(g.grp),
  'magi-2',
  c.id,
  (c.status = 1),
  COALESCE(c.priority, 0),
  COALESCE(c.weight, 0),
  COALESCE(NULLIF(c.tag, ''), 'toapis')
FROM channels c
CROSS JOIN unnest(string_to_array(c."group", ',')) AS g(grp)
WHERE c.type = 59
  AND lower(regexp_replace(c.base_url, '/+$', '')) IN ('https://toapis.com', 'https://toapis.xyz', 'https://toapis.cn')
  AND trim(g.grp) <> ''
ON CONFLICT ("group", model, channel_id) DO NOTHING;

-- 4. Seed per-second retail price in options.ModelPrice (¥0.56 × 1.5 = ¥0.84/s).
-- Preserves any administrator override if already present.
INSERT INTO options (key, value)
VALUES ('ModelPrice', '{"magi-2":0.84}')
ON CONFLICT (key) DO UPDATE
SET value = CASE
  WHEN COALESCE(NULLIF(options.value, ''), '{}')::jsonb ? 'magi-2'
    THEN options.value
  ELSE (
    COALESCE(NULLIF(options.value, ''), '{}')::jsonb
    || EXCLUDED.value::jsonb
  )::text
END;

COMMIT;

\echo '----- magi-2 model / abilities / ModelPrice -----'
SELECT m.model_name, m.kind, m.status, m.tags, c.name AS channel_name, a."group", a.enabled
FROM models m
LEFT JOIN abilities a ON lower(a.model) = 'magi-2'
LEFT JOIN channels c ON c.id = a.channel_id
WHERE m.model_name = 'magi-2' AND m.deleted_at IS NULL
ORDER BY c.name, a."group";

SELECT value::jsonb -> 'magi-2' AS magi_2_price_cny_per_sec
FROM options
WHERE key = 'ModelPrice';
