package service

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
)

// An asset-plan submit whose response was lost (network error, 5xx, an
// unreadable 2xx) leaves its order reserved and unbound: TapCanvas may or may
// not have admitted it. TapCanvas admits a submit only within its admission
// window after the request reaches it, so once that window has passed since
// the order's last forward, its admission lookup is final:
//   - admitted: the order is bound to the job and settled from its receipt;
//   - not admitted on every key of the channel: the reservation is refunded.
// Anything else (lookup unavailable, unknown answer) only defers the check.

// tapCanvasAdmissionMargin covers the 60 s submit timeout and clock skew on
// top of the window TapCanvas reports.
const tapCanvasAdmissionMargin = 5 * 60

// tapCanvasAdmissionMinWindow is the shortest window any TapCanvas release
// has reported (30 min); it only bounds which orders are worth looking up.
const tapCanvasAdmissionMinWindow = 30 * 60

const tapCanvasAdmissionRetrySeconds = 300

type tapCanvasAdmission struct {
	Admitted      bool
	JobID         string
	WindowSeconds int64
}

// ExpireUnadmittedTapCanvasAssetPlans settles due unbound asset-plan orders
// from TapCanvas's admission lookup. It never re-sends a submit.
func ExpireUnadmittedTapCanvasAssetPlans(now int64, client *http.Client) {
	rows, err := model.ListTanvaAssetPlansAwaitingAdmission(TapCanvasAssetPlanModel, now-tapCanvasAdmissionMinWindow-tapCanvasAdmissionMargin, now, 20)
	if err != nil {
		common.SysLog("tapcanvas admission lookup list failed: " + err.Error())
		return
	}
	for i := range rows {
		o := &rows[i]
		if err := settleTapCanvasAdmission(o, now, client); err != nil {
			common.SysLog(fmt.Sprintf("tapcanvas admission pending for tanva order %d: %s", o.ID, err.Error()))
			_ = model.DeferTanvaAssetPlanAdmission(o.ID, now+tapCanvasAdmissionRetrySeconds)
		}
	}
}

func settleTapCanvasAdmission(o *model.TanvaConsumption, now int64, client *http.Client) error {
	channel, err := model.GetChannelById(o.ChannelID, true)
	if err != nil {
		return err
	}
	admission, err := lookupTapCanvasAdmission(channel, o.IdempotencyKey, o.SourceJobID, client)
	if err != nil {
		return err
	}
	if admission.Admitted {
		if err := ParkTapCanvasAssetPlan(o.ID, admission.JobID); err != nil {
			return err
		}
		SyncTapCanvasAssetPlanLogs(o.ID, "")
		return nil
	}
	if o.LastDispatchAt+admission.WindowSeconds+tapCanvasAdmissionMargin > now {
		return errors.New("upstream admission window still open")
	}
	return model.ExpireUnadmittedTanvaAssetPlan(o.ID, o.LastDispatchAt)
}

// lookupTapCanvasAdmission asks every key of the channel: the key that sent
// the submit owns its admission, and the channel's submit key may have
// changed since. Not admitted is concluded only when every key says so.
func lookupTapCanvasAdmission(channel *model.Channel, idempotencyKey, sourceJobID string, client *http.Client) (*tapCanvasAdmission, error) {
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	}
	query := url.Values{"idempotencyKey": {idempotencyKey}}
	if sourceJobID != "" {
		query.Set("sourceJobId", sourceJobID)
	}
	endpoint := strings.TrimRight(channel.GetBaseURL(), "/") + "/v1/asset-plan-admissions?" + query.Encode()
	result := &tapCanvasAdmission{}
	asked := 0
	for _, key := range channel.GetKeys() {
		if key = strings.TrimSpace(key); key == "" {
			continue
		}
		answer, err := fetchTapCanvasAdmission(client, endpoint, key)
		if err != nil {
			return nil, err
		}
		if answer.Admitted {
			return answer, nil
		}
		asked++
		if answer.WindowSeconds > result.WindowSeconds {
			result.WindowSeconds = answer.WindowSeconds
		}
	}
	if asked == 0 {
		return nil, errors.New("channel has no key")
	}
	return result, nil
}

func fetchTapCanvasAdmission(client *http.Client, endpoint, key string) (*tapCanvasAdmission, error) {
	req, err := http.NewRequest(http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Accept", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 64*1024))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("upstream admission lookup returned %d", resp.StatusCode)
	}
	var envelope struct {
		Ret  *int `json:"ret"`
		Data *struct {
			Admitted               *bool  `json:"admitted"`
			JobID                  string `json:"jobId"`
			AdmissionWindowSeconds int64  `json:"admissionWindowSeconds"`
		} `json:"data"`
	}
	if err := common.Unmarshal(body, &envelope); err != nil {
		return nil, err
	}
	data := envelope.Data
	if envelope.Ret == nil || *envelope.Ret != 0 || data == nil || data.Admitted == nil {
		return nil, errors.New("upstream admission lookup answer incomplete")
	}
	if *data.Admitted {
		if !tanvaIdentifier(data.JobID) {
			return nil, errors.New("upstream admission lookup returned no job")
		}
		return &tapCanvasAdmission{Admitted: true, JobID: data.JobID}, nil
	}
	if data.AdmissionWindowSeconds <= 0 {
		return nil, errors.New("upstream admission window missing")
	}
	return &tapCanvasAdmission{WindowSeconds: data.AdmissionWindowSeconds}, nil
}
