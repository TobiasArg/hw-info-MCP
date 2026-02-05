#!/bin/bash

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m'

MCP="node /Users/argtobias/hw-info/dist/index.js"
PASS=0
FAIL=0

test_tool() {
  local name="$1"
  local args="$2"
  local expected="$3"

  echo -n "  $name: $expected... "

  result=$(echo "{\"jsonrpc\":\"2.0\",\"method\":\"tools/call\",\"params\":{\"name\":\"$name\",\"arguments\":$args},\"id\":1}" | $MCP 2>/dev/null)

  if echo "$result" | grep -q "$expected"; then
    echo -e "${GREEN}PASS${NC}"
    ((PASS++))
    return 0
  else
    echo -e "${RED}FAIL${NC}"
    ((FAIL++))
    return 1
  fi
}

test_field() {
  local name="$1"
  local args="$2"
  local field="$3"

  echo -n "  $name: $field... "

  result=$(echo "{\"jsonrpc\":\"2.0\",\"method\":\"tools/call\",\"params\":{\"name\":\"$name\",\"arguments\":$args},\"id\":1}" | $MCP 2>/dev/null)

  if echo "$result" | grep -q "\\\\\"$field\\\\\""; then
    echo -e "${GREEN}PASS${NC}"
    ((PASS++))
    return 0
  elif echo "$result" | grep -q "\"$field\""; then
    echo -e "${GREEN}PASS${NC}"
    ((PASS++))
    return 0
  else
    echo -e "${RED}FAIL${NC}"
    ((FAIL++))
    return 1
  fi
}

echo "=========================================="
echo "     HW-INFO MCP TEST SUITE v2.0"
echo "=========================================="
echo ""

# Test 1: system_info
echo -e "${YELLOW}[1/8] system_info${NC}"
test_field "system_info" "{}" "hostname"
test_field "system_info" "{}" "platform"
test_field "system_info" "{}" "kernel"
test_field "system_info" "{}" "uptime"
echo ""

# Test 2: cpu_usage
echo -e "${YELLOW}[2/8] cpu_usage${NC}"
test_field "cpu_usage" "{}" "model"
test_field "cpu_usage" "{}" "cores"
test_field "cpu_usage" "{}" "physicalCores"
test_field "cpu_usage" "{}" "temperature"
test_field "cpu_usage" "{}" "threads"
test_field "cpu_usage" "{\"perCore\":true}" "usage"
echo ""

# Test 3: memory_usage
echo -e "${YELLOW}[3/8] memory_usage${NC}"
test_field "memory_usage" "{}" "total"
test_field "memory_usage" "{}" "available"
test_field "memory_usage" "{}" "active"
test_field "memory_usage" "{}" "wired"
test_field "memory_usage" "{}" "swap"
test_field "memory_usage" "{\"unit\":\"gb\"}" "GB"
echo ""

# Test 4: disk_usage
echo -e "${YELLOW}[4/8] disk_usage${NC}"
test_field "disk_usage" "{}" "filesystem"
test_field "disk_usage" "{}" "mountpoint"
test_field "disk_usage" "{\"allDisks\":true}" "filesystem"
echo ""

# Test 5: processes
echo -e "${YELLOW}[5/8] processes${NC}"
test_field "processes" "{\"limit\":3}" "pid"
test_field "processes" "{\"limit\":3}" "state"
test_field "processes" "{\"limit\":3}" "threads"
test_field "processes" "{\"sortBy\":\"memory\",\"limit\":3}" "memory"
echo ""

# Test 6: ports
echo -e "${YELLOW}[6/8] ports${NC}"
test_field "ports" "{}" "localPort"
test_field "ports" "{}" "connections"
test_field "ports" "{\"state\":\"listen\"}" "protocol"
echo ""

# Test 7: kill_process (error handling)
echo -e "${YELLOW}[7/8] kill_process${NC}"
test_tool "kill_process" "{}" "Must provide either pid or name"
test_field "kill_process" "{\"pid\":999999}" "graceful"
test_field "kill_process" "{\"pid\":999999}" "childrenKilled"
echo ""

# Test 8: network_info
echo -e "${YELLOW}[8/8] network_info${NC}"
test_field "network_info" "{}" "interfaces"
test_field "network_info" "{}" "defaultGateway"
test_field "network_info" "{}" "dns"
test_field "network_info" "{\"includePublicIP\":true}" "publicIP"
echo ""

echo "=========================================="
echo -e "  Results: ${GREEN}$PASS passed${NC}, ${RED}$FAIL failed${NC}"
echo "=========================================="

if [ $FAIL -gt 0 ]; then
  exit 1
fi
