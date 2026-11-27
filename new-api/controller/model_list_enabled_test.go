package controller

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestGetModelListEnabledFilterAndCrossChannelDedupe(t *testing.T) {
	const fixtureEnv = "TANVA_MODEL_LIST_ENABLED_FIXTURE"
	if os.Getenv(fixtureEnv) != "1" {
		ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
		defer cancel()
		cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestGetModelListEnabledFilterAndCrossChannelDedupe$", "-test.count=1", "-test.v")
		cmd.Env = append(os.Environ(), fixtureEnv+"=1")
		output, err := cmd.CombinedOutput()
		require.NoError(t, err, "%s", output)
		return
	}

	dbBefore, logDBBefore := model.DB, model.LOG_DB
	sqliteBefore, mysqlBefore, postgresBefore := common.UsingSQLite, common.UsingMySQL, common.UsingPostgreSQL
	redisBefore, memoryBefore := common.RedisEnabled, common.MemoryCacheEnabled
	masterBefore, sqlitePathBefore := common.IsMasterNode, common.SQLitePath
	selfUseBefore, ginModeBefore := operation_setting.SelfUseModeEnabled, gin.Mode()
	priceBefore := ratio_setting.ModelPrice2JSONString()
	usableGroupsBefore := setting.UserUsableGroups2JSONString()
	t.Cleanup(func() {
		model.DB, model.LOG_DB = dbBefore, logDBBefore
		common.UsingSQLite, common.UsingMySQL, common.UsingPostgreSQL = sqliteBefore, mysqlBefore, postgresBefore
		common.RedisEnabled, common.MemoryCacheEnabled = redisBefore, memoryBefore
		common.IsMasterNode, common.SQLitePath = masterBefore, sqlitePathBefore
		operation_setting.SelfUseModeEnabled = selfUseBefore
		gin.SetMode(ginModeBefore)
		require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(priceBefore))
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(usableGroupsBefore))
	})

	common.UsingSQLite, common.UsingMySQL, common.UsingPostgreSQL = true, false, false
	common.RedisEnabled, common.MemoryCacheEnabled = false, false
	operation_setting.SelfUseModeEnabled = false
	gin.SetMode(gin.TestMode)
	require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(`{"magi-2":0.84,"no-res-video":0.5}`))
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"default":"Default","vip":"VIP"}`))

	t.Setenv("SQL_DSN", "local-model-list-enabled-fixture")
	t.Setenv("LOG_SQL_DSN", "")
	common.IsMasterNode = false
	common.SQLitePath = filepath.Join(t.TempDir(), "model-list-enabled.sqlite")
	require.NoError(t, model.InitDB())
	db := model.DB
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { require.NoError(t, sqlDB.Close()) })
	require.NoError(t, db.AutoMigrate(&model.Channel{}, &model.Ability{}, &model.Model{}, &model.Vendor{}))
	model.DB, model.LOG_DB = db, db

	// Active channels with keys
	require.NoError(t, db.Create(&model.Channel{Id: 1, Name: "toapis-cn", Type: 59, Status: 1, Key: "sk-live-1", Models: "magi-2,no-res-video", Group: "default"}).Error)
	require.NoError(t, db.Create(&model.Channel{Id: 2, Name: "toapis-global", Type: 59, Status: 1, Key: "sk-live-2", Models: "Magi-2", Group: "vip"}).Error)
	// Disabled channel
	require.NoError(t, db.Create(&model.Channel{Id: 3, Name: "disabled-ch", Type: 59, Status: 2, Key: "sk-disabled", Models: "disabled-ch-video", Group: "default"}).Error)
	// Channel with blank key
	require.NoError(t, db.Create(&model.Channel{Id: 4, Name: "blank-key-ch", Type: 59, Status: 1, Key: "   ", Models: "blank-key-video", Group: "default"}).Error)

	magiParams := `[{"key":"duration","type":"number","min":4,"max":30,"step":1},{"key":"resolution","type":"enum","default":"1080p","options":[{"value":"1080p","label":"1080P"}]}]`
	// Model rows: include mixed-case duplicate for magi-2 to test strict cross-channel/case dedupe.
	require.NoError(t, db.Create(&model.Model{ModelName: "Magi-2", Kind: "video", Status: 1, ParamsDef: magiParams, Capabilities: `["text_to_video"]`}).Error)
	require.NoError(t, db.Create(&model.Model{ModelName: "magi-2", Kind: "video", Status: 1, ParamsDef: magiParams, Capabilities: `["text_to_video","native_audio"]`}).Error)
	require.NoError(t, db.Create(&model.Model{ModelName: "no-res-video", Kind: "video", Status: 1, ParamsDef: `[{"key":"duration","type":"number","min":4,"max":10}]`}).Error)
	require.NoError(t, db.Create(&model.Model{ModelName: "no-ability-video", Kind: "video", Status: 1, ParamsDef: magiParams}).Error)
	require.NoError(t, db.Create(&model.Model{ModelName: "disabled-ability-video", Kind: "video", Status: 1, ParamsDef: magiParams}).Error)
	require.NoError(t, db.Create(&model.Model{ModelName: "disabled-ch-video", Kind: "video", Status: 1, ParamsDef: magiParams}).Error)
	require.NoError(t, db.Create(&model.Model{ModelName: "blank-key-video", Kind: "video", Status: 1, ParamsDef: magiParams}).Error)
	disabledMeta := model.Model{ModelName: "disabled-meta-video", Kind: "video", Status: 2, ParamsDef: magiParams}
	require.NoError(t, db.Create(&disabledMeta).Error)
	require.NoError(t, db.Model(&model.Model{}).Where("id = ?", disabledMeta.Id).Update("status", 0).Error)

	// Abilities
	require.NoError(t, db.Create(&model.Ability{ChannelId: 1, Model: "magi-2", Group: "default", Enabled: true}).Error)
	require.NoError(t, db.Create(&model.Ability{ChannelId: 2, Model: "Magi-2", Group: "vip", Enabled: true}).Error)
	require.NoError(t, db.Create(&model.Ability{ChannelId: 1, Model: "no-res-video", Group: "default", Enabled: true}).Error)
	require.NoError(t, db.Create(&model.Ability{ChannelId: 1, Model: "disabled-ability-video", Group: "default", Enabled: false}).Error)
	require.NoError(t, db.Create(&model.Ability{ChannelId: 3, Model: "disabled-ch-video", Group: "default", Enabled: true}).Error)
	require.NoError(t, db.Create(&model.Ability{ChannelId: 4, Model: "blank-key-video", Group: "default", Enabled: true}).Error)
	require.NoError(t, db.Create(&model.Ability{ChannelId: 1, Model: "disabled-meta-video", Group: "default", Enabled: true}).Error)

	router := gin.New()
	router.GET("/api/models/list", GetModelList)
	router.GET("/api/pricing", GetPricing)

	// 1. GET /api/models/list?enabled=true -> strictly active abilities on active keyed channels, deduplicated.
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/models/list?enabled=true", nil))
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var listResp struct {
		Success bool          `json:"success"`
		Data    []model.Model `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &listResp))
	require.True(t, listResp.Success)
	names := make([]string, 0, len(listResp.Data))
	for _, m := range listResp.Data {
		names = append(names, m.ModelName)
	}
	require.ElementsMatch(t, []string{"magi-2", "no-res-video"}, names)

	// 2. GET /api/models/list?enabled=true&require_video_spec=true -> drops no-res-video, keeps single magi-2.
	rec2 := httptest.NewRecorder()
	router.ServeHTTP(rec2, httptest.NewRequest(http.MethodGet, "/api/models/list?enabled=true&require_video_spec=true", nil))
	require.Equal(t, http.StatusOK, rec2.Code, rec2.Body.String())
	var listResp2 struct {
		Success bool          `json:"success"`
		Data    []model.Model `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec2.Body.Bytes(), &listResp2))
	require.Len(t, listResp2.Data, 1)
	require.Equal(t, "magi-2", listResp2.Data[0].ModelName)

	// 3. GET /api/pricing -> merges magi-2 across both channels/groups into ONE entry with both groups and param_pricing.
	model.RefreshPricing()
	rec3 := httptest.NewRecorder()
	router.ServeHTTP(rec3, httptest.NewRequest(http.MethodGet, "/api/pricing", nil))
	require.Equal(t, http.StatusOK, rec3.Code, rec3.Body.String())
	var pricingResp struct {
		Success bool            `json:"success"`
		Data    []model.Pricing `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec3.Body.Bytes(), &pricingResp))
	require.True(t, pricingResp.Success)

	magiEntries := make([]model.Pricing, 0)
	for _, item := range pricingResp.Data {
		if item.ModelName == "magi-2" || item.ModelName == "Magi-2" {
			magiEntries = append(magiEntries, item)
		}
	}
	require.Len(t, magiEntries, 1, "magi-2 enabled across 2 channels/groups must deduplicate into one pricing entry")
	require.Equal(t, "magi-2", magiEntries[0].ModelName)
	require.ElementsMatch(t, []string{"default", "vip"}, magiEntries[0].EnableGroup)
	require.NotNil(t, magiEntries[0].ParamPricing)
	require.Len(t, magiEntries[0].ParamPricing.UnitPrices, 1)
	require.InDelta(t, 0.84, magiEntries[0].ParamPricing.UnitPrices[0].CnyPerSecond, 1e-9)
	require.Len(t, magiEntries[0].ParamPricing.Results, 27)
}
