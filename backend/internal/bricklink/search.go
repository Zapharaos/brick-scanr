package bricklink

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/Zapharaos/brick-scanr-backend/internal/database"
	"github.com/Zapharaos/brick-scanr-backend/internal/redis"
	"go.uber.org/zap"
	"golang.org/x/text/language"
)

// MaxSearchResults is how many items of each kind a search returns at most. They come in one
// request: BrickLink stops serving the next pages after a depth that varies.
const MaxSearchResults = 200

// Search for LEGO elements on BrickLink, cache first
func (c *Client) Search(ctx context.Context, query string, itemType string, lang language.Tag) (SearchResults, error) {
	key := fmt.Sprintf("search:bricklink:%s:%s:%s", lang, itemType, strings.ToLower(strings.TrimSpace(query)))

	var results SearchResults
	cached, err := redis.Get(ctx, key)
	if err == nil && json.Unmarshal([]byte(cached), &results) == nil {
		return results, nil
	}

	results, err = c.fetchSearch(ctx, query, itemType, lang)
	if err != nil {
		return SearchResults{}, err
	}

	// Not a critical error, the next search will ask BrickLink again
	resultsJSON, err := json.Marshal(results)
	if err == nil {
		err = redis.Set(ctx, key, resultsJSON, database.DB().Redis().TTLS.Search)
	}
	if err != nil {
		zap.L().Warn("Failed to cache the BrickLink search", zap.Error(err), zap.String("query", query))
	}
	return results, nil
}

func (c *Client) fetchSearch(ctx context.Context, query string, itemType string, lang language.Tag) (SearchResults, error) {
	baseURL := "https://www.bricklink.com/ajax/clone/search/searchproduct.ajax"
	params := url.Values{}
	params.Add("q", query)
	params.Add("st", "0")
	params.Add("cond", "")
	params.Add("type", itemType)
	params.Add("cat", "")
	params.Add("yf", "0")
	params.Add("yt", "0")
	params.Add("loc", "")
	params.Add("reg", "0")
	params.Add("ca", "0")
	params.Add("ss", "")
	params.Add("pmt", "")
	params.Add("nmp", "0")
	params.Add("color", "-1")
	params.Add("min", "0")
	params.Add("max", "0")
	params.Add("minqty", "0")
	params.Add("nosuperlot", "1")
	params.Add("incomplete", "0")
	params.Add("showempty", "1")
	params.Add("rpp", strconv.Itoa(MaxSearchResults))
	params.Add("pi", "1")
	params.Add("ci", "0")

	requestURL := fmt.Sprintf("%s?%s", baseURL, params.Encode())

	req, err := http.NewRequestWithContext(ctx, "GET", requestURL, nil)
	if err != nil {
		return SearchResults{}, fmt.Errorf("failed to create request: %w", err)
	}

	req.Header.Set("Accept", "application/json, text/javascript, */*; q=0.01")
	req.Header.Set("Accept-Language", lang.String()+",en;q=0.9")
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
	req.Header.Set("Referer", "https://www.bricklink.com/")
	req.Header.Set("X-Requested-With", "XMLHttpRequest")

	zap.L().Info("Searching LEGO sets on BrickLink", zap.String("query", query))

	// Execute the request with rate limiting and retry
	resp, err := c.throttler.DoWithRetry(ctx, c.httpClient, req)
	if err != nil {
		return SearchResults{}, fmt.Errorf("failed to fetch data: %w", err)
	}
	defer resp.Body.Close()

	// Log rate limit headers if present
	c.throttler.LogRateLimitHeaders(resp)

	if resp.StatusCode != http.StatusOK {
		return SearchResults{}, fmt.Errorf("unexpected status code: %d", resp.StatusCode)
	}

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return SearchResults{}, fmt.Errorf("failed to read response body: %w", err)
	}

	var searchResp searchResponse
	if err := json.Unmarshal(body, &searchResp); err != nil {
		return SearchResults{}, fmt.Errorf("failed to parse JSON response: %w", err)
	}

	if searchResp.ReturnCode != 0 {
		return SearchResults{}, fmt.Errorf("search API returned error code %d: %s", searchResp.ReturnCode, searchResp.ReturnMessage)
	}

	var results SearchResults

	// Filter for only sets (type "S") and parts (type "P"), ignoring other types like minifigures, instructions, etc.
	for _, typeList := range searchResp.Result.TypeList {

		// Sets
		if typeList.Type == "S" {
			results.Count.Sets = typeList.Count
			for _, item := range typeList.Items {
				if item.TypeItem == "S" {
					results.Sets = append(results.Sets, item)
				}
			}
		}

		// Parts
		if typeList.Type == "P" {
			results.Count.Parts = typeList.Count
			for _, item := range typeList.Items {
				if item.TypeItem == "P" {
					results.Parts = append(results.Parts, item)
				}
			}
		}
	}

	zap.L().Info("Found LEGO sets on BrickLink",
		zap.String("query", query),
		zap.Int("set_count", len(results.Sets)))

	return results, nil
}
