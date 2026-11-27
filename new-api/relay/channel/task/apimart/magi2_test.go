package apimart

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
)

func TestIsToAPISBaseURLSupportsCNAndRejectsSpoof(t *testing.T) {
	for _, valid := range []string{
		"https://toapis.com",
		"https://toapis.com/",
		"https://api.toapis.com",
		"https://toapis.cn",
		"https://toapis.cn/",
		"https://toapis.xyz",
	} {
		if !isToAPISBaseURL(valid) {
			t.Fatalf("expected %q to be recognized as ToAPIs", valid)
		}
	}
	for _, invalid := range []string{
		"https://api.apimart.ai",
		"https://toapis.cn.example.test",
		"https://nottoapis.cn",
		"",
	} {
		if isToAPISBaseURL(invalid) {
			t.Fatalf("expected %q NOT to be recognized as ToAPIs", invalid)
		}
	}
}

func TestBuildMagi2PayloadTextToVideoStrictWhitelist(t *testing.T) {
	seedZero := int64(0)
	payload, err := BuildSubmitPayload(&relaycommon.TaskSubmitReq{
		Model:       "magi-2",
		Prompt:      "A boat crosses a quiet lake at sunrise.",
		Size:        "1920x1080", // must NOT appear in serialized JSON
		Resolution:  "1080P",
		AspectRatio: "16:9",
		Duration:    5,
		Seed:        &seedZero,
		Metadata: map[string]interface{}{
			"vendor":      "toapis",
			"watermark":   true,
			"options":     map[string]any{"foo": "bar"},
			"unknown_key": "must_be_dropped",
		},
	})
	if err != nil {
		t.Fatalf("BuildSubmitPayload error: %v", err)
	}

	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal error: %v", err)
	}
	var obj map[string]any
	if err := json.Unmarshal(raw, &obj); err != nil {
		t.Fatalf("unmarshal error: %v", err)
	}

	allowed := map[string]bool{
		"model":                 true,
		"video_generation_mode": true,
		"prompt":                true,
		"duration":              true,
		"aspect_ratio":          true,
		"resolution":            true,
		"generate_audio":        true,
		"seed":                  true,
	}
	for k := range obj {
		if !allowed[k] {
			t.Fatalf("disallowed key %q leaked into magi-2 JSON: %s", k, string(raw))
		}
	}
	if obj["model"] != "magi-2" {
		t.Fatalf("model=%v", obj["model"])
	}
	if obj["video_generation_mode"] != "text_to_video" {
		t.Fatalf("mode=%v", obj["video_generation_mode"])
	}
	if obj["resolution"] != "1080p" {
		t.Fatalf("resolution=%v", obj["resolution"])
	}
	if obj["duration"] != float64(5) {
		t.Fatalf("duration=%v", obj["duration"])
	}
	if obj["generate_audio"] != true {
		t.Fatalf("generate_audio=%v", obj["generate_audio"])
	}
	if obj["seed"] != float64(0) {
		t.Fatalf("seed=%v want 0 preserved", obj["seed"])
	}
}

func TestBuildMagi2PayloadFirstLastFrameMapsTwoImagesAndOmitsAspect(t *testing.T) {
	audioOff := false
	payload, err := BuildSubmitPayload(&relaycommon.TaskSubmitReq{
		Model:         "magi-2",
		Mode:          "start_end",
		Prompt:        "Smooth transition from first frame to ending frame.",
		Images:        []string{"https://cdn.example.com/first.jpg", "https://cdn.example.com/last.jpg"},
		Duration:      8,
		GenerateAudio: &audioOff,
	})
	if err != nil {
		t.Fatalf("BuildSubmitPayload error: %v", err)
	}
	if payload.VideoGenerationMode != "first_frame_image_to_video" {
		t.Fatalf("mode=%q", payload.VideoGenerationMode)
	}
	if len(payload.ImageUrls) != 1 || payload.ImageUrls[0] != "https://cdn.example.com/first.jpg" {
		t.Fatalf("image_urls=%v", payload.ImageUrls)
	}
	if payload.LastFrameURL != "https://cdn.example.com/last.jpg" {
		t.Fatalf("last_frame_url=%q", payload.LastFrameURL)
	}
	if payload.AspectRatio != "" {
		t.Fatalf("aspect_ratio=%q want empty to follow first frame", payload.AspectRatio)
	}
	if payload.GenerateAudio == nil || *payload.GenerateAudio {
		t.Fatalf("generate_audio=%v want false", payload.GenerateAudio)
	}
}

func TestBuildMagi2PayloadReferenceToVideoMixedMedia(t *testing.T) {
	payload, err := BuildSubmitPayload(&relaycommon.TaskSubmitReq{
		Model:               "magi-2",
		VideoGenerationMode: "reference_to_video",
		Prompt:              "Follow subject, motion, and ambience.",
		ImageUrls:           []string{"https://cdn.example.com/subj.png"},
		VideoUrls:           []string{"https://cdn.example.com/motion.mp4"},
		ReferenceAudios:     []string{"https://cdn.example.com/sound.wav"},
		Duration:            12,
		AspectRatio:         "9:16",
		Resolution:          "1080p",
	})
	if err != nil {
		t.Fatalf("BuildSubmitPayload error: %v", err)
	}
	if payload.VideoGenerationMode != "reference_to_video" {
		t.Fatalf("mode=%q", payload.VideoGenerationMode)
	}
	if len(payload.ImageUrls) != 1 || len(payload.VideoUrls) != 1 || len(payload.AudioUrls) != 1 {
		t.Fatalf("media mismatch: img=%v vid=%v aud=%v", payload.ImageUrls, payload.VideoUrls, payload.AudioUrls)
	}
	if payload.LastFrameURL != "" {
		t.Fatalf("last_frame_url must be omitted in reference_to_video")
	}
}

func TestBuildMagi2PayloadRejectsInvalidInputs(t *testing.T) {
	negSeed := int64(-1)
	cases := []struct {
		name string
		req  relaycommon.TaskSubmitReq
	}{
		{
			name: "duration_below_min",
			req:  relaycommon.TaskSubmitReq{Model: "magi-2", Prompt: "test", Duration: 3},
		},
		{
			name: "duration_above_max",
			req:  relaycommon.TaskSubmitReq{Model: "magi-2", Prompt: "test", Duration: 31},
		},
		{
			name: "unsupported_resolution",
			req:  relaycommon.TaskSubmitReq{Model: "magi-2", Prompt: "test", Duration: 5, Resolution: "720p"},
		},
		{
			name: "unsupported_aspect_ratio",
			req:  relaycommon.TaskSubmitReq{Model: "magi-2", Prompt: "test", Duration: 5, AspectRatio: "2:1"},
		},
		{
			name: "negative_seed",
			req:  relaycommon.TaskSubmitReq{Model: "magi-2", Prompt: "test", Duration: 5, Seed: &negSeed},
		},
		{
			name: "t2v_with_image",
			req:  relaycommon.TaskSubmitReq{Model: "magi-2", VideoGenerationMode: "text_to_video", Prompt: "test", Images: []string{"https://cdn.example.com/a.png"}},
		},
		{
			name: "first_frame_missing_image",
			req:  relaycommon.TaskSubmitReq{Model: "magi-2", VideoGenerationMode: "first_frame_image_to_video", Prompt: "test"},
		},
		{
			name: "first_frame_with_video",
			req:  relaycommon.TaskSubmitReq{Model: "magi-2", VideoGenerationMode: "first_frame_image_to_video", Prompt: "test", Images: []string{"https://cdn.example.com/a.png"}, VideoUrls: []string{"https://cdn.example.com/a.mp4"}},
		},
		{
			name: "reference_without_media",
			req:  relaycommon.TaskSubmitReq{Model: "magi-2", VideoGenerationMode: "reference_to_video", Prompt: "test"},
		},
		{
			name: "reference_with_last_frame",
			req:  relaycommon.TaskSubmitReq{Model: "magi-2", VideoGenerationMode: "reference_to_video", Prompt: "test", Images: []string{"https://cdn.example.com/a.png"}, LastFrameURL: "https://cdn.example.com/b.png"},
		},
		{
			name: "data_uri_rejected",
			req:  relaycommon.TaskSubmitReq{Model: "magi-2", VideoGenerationMode: "first_frame_image_to_video", Prompt: "test", Images: []string{"data:image/png;base64,iVBORw0KGgo="}},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := BuildSubmitPayload(&tc.req); err == nil {
				t.Fatalf("expected error for %s", tc.name)
			}
		})
	}
}

func TestMagi2BillingUsesOutputSecondsAndModelPrice(t *testing.T) {
	priceBefore := ratio_setting.ModelPrice2JSONString()
	t.Cleanup(func() {
		_ = ratio_setting.UpdateModelPriceByJSONString(priceBefore)
	})

	if err := ratio_setting.UpdateModelPriceByJSONString(`{"magi-2":0.84}`); err != nil {
		t.Fatal(err)
	}

	tests := []struct {
		name        string
		body        string
		wantSeconds float64
		wantCredits string
	}{
		{
			name:        "5s_t2v",
			body:        `{"model":"magi-2","prompt":"sunset","duration":5,"resolution":"1080p","aspect_ratio":"16:9"}`,
			wantSeconds: 5,
			wantCredits: "420",
		},
		{
			name:        "10s_muted_reference_same_billing",
			body:        `{"model":"magi-2","video_generation_mode":"reference_to_video","prompt":"motion","duration":10,"generate_audio":false,"video_urls":["https://cdn.example.com/ref.mp4"]}`,
			wantSeconds: 10,
			wantCredits: "840",
		},
		{
			name:        "30s_max_duration",
			body:        `{"model":"magi-2","prompt":"long scene","duration":30}`,
			wantSeconds: 30,
			wantCredits: "2520",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			c := newSeedance2BillingContext(t, tc.body)
			adaptor := &TaskAdaptor{}
			info := &relaycommon.RelayInfo{
				OriginModelName: "magi-2",
				TaskRelayInfo:   &relaycommon.TaskRelayInfo{},
				ChannelMeta:     &relaycommon.ChannelMeta{UpstreamModelName: "magi-2"},
			}
			if taskErr := adaptor.ValidateRequestAndSetAction(c, info); taskErr != nil {
				t.Fatalf("ValidateRequestAndSetAction error: %v", taskErr)
			}
			ratios, taskErr := adaptor.EstimateBillingChecked(c, info)
			if taskErr != nil {
				t.Fatalf("EstimateBillingChecked error: %v", taskErr)
			}
			if ratios["seconds"] != tc.wantSeconds {
				t.Fatalf("seconds=%v want %v", ratios["seconds"], tc.wantSeconds)
			}
			if got := c.Writer.Header().Get("X-NewApi-Consumed-Credits"); got != tc.wantCredits {
				t.Fatalf("X-NewApi-Consumed-Credits=%q want %q", got, tc.wantCredits)
			}
		})
	}

	// Admin price override in ModelPrice must automatically update consumed credits.
	if err := ratio_setting.UpdateModelPriceByJSONString(`{"magi-2":1.00}`); err != nil {
		t.Fatal(err)
	}
	c := newSeedance2BillingContext(t, `{"model":"magi-2","prompt":"override","duration":5}`)
	adaptor := &TaskAdaptor{}
	info := &relaycommon.RelayInfo{
		OriginModelName: "magi-2",
		TaskRelayInfo:   &relaycommon.TaskRelayInfo{},
		ChannelMeta:     &relaycommon.ChannelMeta{UpstreamModelName: "magi-2"},
	}
	if taskErr := adaptor.ValidateRequestAndSetAction(c, info); taskErr != nil {
		t.Fatal(taskErr)
	}
	if _, taskErr := adaptor.EstimateBillingChecked(c, info); taskErr != nil {
		t.Fatal(taskErr)
	}
	if got := c.Writer.Header().Get("X-NewApi-Consumed-Credits"); got != "500" {
		t.Fatalf("override X-NewApi-Consumed-Credits=%q want 500", got)
	}
}

func TestMagi2BillingRejectsInvalidSpec(t *testing.T) {
	c := newSeedance2BillingContext(t, `{"model":"magi-2","prompt":"test","duration":2,"resolution":"1080p"}`)
	adaptor := &TaskAdaptor{}
	info := &relaycommon.RelayInfo{
		OriginModelName: "magi-2",
		TaskRelayInfo:   &relaycommon.TaskRelayInfo{},
		ChannelMeta:     &relaycommon.ChannelMeta{UpstreamModelName: "magi-2"},
	}
	if taskErr := adaptor.ValidateRequestAndSetAction(c, info); taskErr != nil {
		t.Fatal(taskErr)
	}
	_, taskErr := adaptor.EstimateBillingChecked(c, info)
	if taskErr == nil || taskErr.Code != "invalid_magi_2_spec" {
		t.Fatalf("taskErr=%v want invalid_magi_2_spec", taskErr)
	}
}

func TestToAPIsMagi2SubmitAndPollEnvelopes(t *testing.T) {
	gin.SetMode(gin.TestMode)
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	adaptor := &TaskAdaptor{}
	info := &relaycommon.RelayInfo{
		OriginModelName: "magi-2",
		TaskRelayInfo: &relaycommon.TaskRelayInfo{
			PublicTaskID: "task_public_magi2",
		},
	}

	resp := &http.Response{
		StatusCode: http.StatusOK,
		Body: io.NopCloser(strings.NewReader(`{
			"id":"tsk_vid_01M840FXWTM23BKN1JR68C5XEM",
			"object":"generation.task",
			"model":"magi-2",
			"status":"queued",
			"progress":0,
			"created_at":1795575600
		}`)),
	}
	taskID, _, taskErr := adaptor.DoResponse(c, resp, info)
	if taskErr != nil {
		t.Fatalf("DoResponse error: %v", taskErr)
	}
	if taskID != "tsk_vid_01M840FXWTM23BKN1JR68C5XEM" {
		t.Fatalf("taskID=%q", taskID)
	}

	parsed, err := adaptor.ParseTaskResult([]byte(`{
		"id":"tsk_vid_01M840FXWTM23BKN1JR68C5XEM",
		"object":"generation.task",
		"status":"completed",
		"progress":100,
		"result":{"type":"video","data":[{"url":"https://files.toapis.cn/magi2.mp4"}]}
	}`))
	if err != nil {
		t.Fatalf("ParseTaskResult error: %v", err)
	}
	if parsed.Status != model.TaskStatusSuccess || parsed.Url != "https://files.toapis.cn/magi2.mp4" {
		t.Fatalf("parsed=%+v", parsed)
	}
}
